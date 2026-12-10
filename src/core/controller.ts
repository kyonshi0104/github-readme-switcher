import type { ExtensionSettings } from '../platform/storage.js';
import { scrollToMarkdownAnchor } from './anchor-scroll.js';
import {
  detectLocalizedReadmes,
  findPreferredAutoSwitchTarget,
  type LocalizedReadmeEntry,
  partitionLanguageTabs,
} from './detector.js';
import { MarkdownFetcher } from './fetcher.js';
import { findReadmeOverviewDom, type ReadmeOverviewDom } from './github/overview-dom.js';
import { collectDirectoryFileNames, extractRepoContext } from './github/repo-context.js';
import { bindMarkdownLinkInterception } from './link-interception.js';
import {
  bindNativeTabCoexistence,
  type NativeTabCoexistenceController,
} from './native-tab-coexistence.js';
import { isDefaultTarget, type RepoContext } from './resolver.js';
import { InlineHistoryRouter, type RouteTarget } from './router.js';
import { type InjectedOverviewUI, mountOverviewUI } from './ui/overview-ui.js';

export interface ControllerDependencies {
  doc?: Document;
  win?: Window;
  fetcher?: MarkdownFetcher;
  getSettings: () => Promise<ExtensionSettings>;
  subscribeSettings?: (listener: (settings: ExtensionSettings) => void) => () => void;
}

/**
 * Coordinates repository page lifecycle, Turbo / React SPA re-mounts,
 * localized README tab injection, and inline `.md` link interception.
 */
export class ReadmeExtensionController {
  private readonly doc: Document;
  private readonly win: Window;
  private readonly fetcher: MarkdownFetcher;
  private readonly getSettings: () => Promise<ExtensionSettings>;
  private readonly subscribeSettings?: (listener: (settings: ExtensionSettings) => void) => () => void;

  private settings: ExtensionSettings | null = null;
  private unsubscribeSettings: (() => void) | null = null;
  private mutationObserver: MutationObserver | null = null;
  private reconcileTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingForceContextCheck = false;

  private mountedOverviewRoot: HTMLElement | null = null;
  private mountedPathname = '';
  private mountedRef = '';
  private context: RepoContext | null = null;
  private ui: InjectedOverviewUI | null = null;
  private router: InlineHistoryRouter | null = null;
  private nativeTabCoexistence: NativeTabCoexistenceController | null = null;
  private pageAbort: AbortController | null = null;
  private fetchAbort: AbortController | null = null;

  private activeFilePath = '';
  private activeFileRef = '';
  private isStarted = false;

  private readonly boundReconcile: () => void;
  private readonly boundBeforeCache: () => void;

  constructor(deps: ControllerDependencies) {
    this.doc = deps.doc ?? document;
    this.win = deps.win ?? window;
    this.fetcher = deps.fetcher ?? new MarkdownFetcher();
    this.getSettings = deps.getSettings;
    this.subscribeSettings = deps.subscribeSettings;

    this.boundReconcile = () => this.scheduleReconcile(40, true);
    this.boundBeforeCache = () => this.teardownPageMount();
  }

  async start(): Promise<void> {
    if (this.isStarted) return;
    this.isStarted = true;

    this.settings = await this.getSettings();
    if (this.subscribeSettings) {
      this.unsubscribeSettings = this.subscribeSettings((nextSettings) => {
        this.settings = nextSettings;
        const preserveRoute = this.router?.getCurrentRoute() ?? null;
        this.teardownPageMount();
        this.reconcileNow(preserveRoute);
      });
    }

    this.doc.addEventListener('turbo:load', this.boundReconcile);
    this.doc.addEventListener('turbo:render', this.boundReconcile);
    this.doc.addEventListener('turbo:before-cache', this.boundBeforeCache);
    this.doc.addEventListener('pjax:end', this.boundReconcile);

    this.mutationObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        const target = m.target as HTMLElement | null;
        if (target?.closest?.('[data-gh-readme-ext-ui]')) {
          continue;
        }
        this.scheduleReconcile(80, false);
        break;
      }
    });

    if (this.doc.body) {
      this.mutationObserver.observe(this.doc.body, { childList: true, subtree: true });
    }

    this.reconcileNow();
  }

  stop(): void {
    if (!this.isStarted) return;
    this.isStarted = false;

    if (this.reconcileTimer !== null) {
      clearTimeout(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    this.pendingForceContextCheck = false;

    this.doc.removeEventListener('turbo:load', this.boundReconcile);
    this.doc.removeEventListener('turbo:render', this.boundReconcile);
    this.doc.removeEventListener('turbo:before-cache', this.boundBeforeCache);
    this.doc.removeEventListener('pjax:end', this.boundReconcile);

    this.mutationObserver?.disconnect();
    this.mutationObserver = null;

    this.unsubscribeSettings?.();
    this.unsubscribeSettings = null;

    this.teardownPageMount();
  }

  private scheduleReconcile(delayMs: number, forceContextCheck = false): void {
    if (forceContextCheck) {
      this.pendingForceContextCheck = true;
    }
    if (this.reconcileTimer !== null) return;
    this.reconcileTimer = setTimeout(() => {
      this.reconcileTimer = null;
      const shouldForceCheck = this.pendingForceContextCheck;
      this.pendingForceContextCheck = false;
      this.reconcileNow(null, { skipContextCheckIfMounted: !shouldForceCheck });
    }, delayMs);
  }

  reconcileNow(
    forcedRoute?: RouteTarget | null,
    options?: { skipContextCheckIfMounted?: boolean },
  ): void {
    if (!this.settings) return;

    const isMountedOnSamePath = Boolean(
      this.ui &&
        this.mountedOverviewRoot &&
        this.mountedOverviewRoot.isConnected &&
        this.ui.isConnected() &&
        this.mountedPathname === this.win.location.pathname,
    );

    // Avoid re-parsing large embeddedData JSON on routine DOM mutations when already mounted
    // on the same pathname. Turbo/PJAX events and explicit calls still check ref changes below.
    if (options?.skipContextCheckIfMounted && !forcedRoute && isMountedOnSamePath) {
      return;
    }

    const extracted = extractRepoContext(this.doc, this.win.location);
    if (!extracted) {
      if (this.ui) this.teardownPageMount();
      return;
    }

    const { context, fileNames } = extracted;

    // If already mounted on the exact same overview card & ref & pathname and UI is still attached,
    // keep the existing session alive (even when React switches between README and License inside overviewRoot).
    if (isMountedOnSamePath && this.mountedRef === context.ref) {
      return;
    }

    const dom = findReadmeOverviewDom(this.doc);
    if (!dom) {
      if (this.ui) {
        this.teardownPageMount();
      }
      return;
    }

    this.teardownPageMount();
    this.mountOnOverview(context, fileNames, dom, forcedRoute ?? null);
  }

  private mountOnOverview(
    context: RepoContext,
    embeddedFileNames: readonly string[],
    dom: ReadmeOverviewDom,
    forcedRoute: RouteTarget | null,
  ): void {
    if (!this.settings) return;

    const directoryFileNames = collectDirectoryFileNames(
      this.doc,
      context.owner,
      context.repo,
      context.ref,
      context.currentDir,
      embeddedFileNames,
    );

    const detected = detectLocalizedReadmes({
      context,
      directoryFileNames,
      readmeRoot: dom.nativeMarkdownArticle,
      origin: this.win.location.origin,
    });

    const { directTabs, overflowTabs } = partitionLanguageTabs(
      detected,
      this.settings.preferredLanguages,
      this.settings.maxDirectTabs,
    );

    this.context = context;
    this.mountedOverviewRoot = dom.overviewRoot;
    this.mountedPathname = this.win.location.pathname;
    this.mountedRef = context.ref;
    this.activeFilePath = context.defaultReadmePath;
    this.activeFileRef = context.ref;
    this.pageAbort = new AbortController();

    this.router = new InlineHistoryRouter(
      context,
      (route) => {
        void this.applyRoute(route, { updateHistory: false });
      },
      this.win,
    );

    this.ui = mountOverviewUI(this.doc, dom, directTabs, overflowTabs, {
      onSelectDefaultReadme: () => {
        this.handleSelectDefaultReadme();
      },
      onSelectLocalizedReadme: (entry) => {
        this.handleSelectLocalizedReadme(entry);
      },
      onNavigateHash: (hash) => {
        if (!this.router) return;
        const currentRoute = this.router.getCurrentRoute();
        this.router.navigate({ ...currentRoute, hash }, { mode: 'push' });
      },
    },
    {
      showCopyPathButton: this.settings.showCopyPathButton,
      showOpenFileButton: this.settings.showOpenFileButton,
    },
    );

    // Preserve listener registration order: native tab coexistence -> capture-phase link interception
    this.nativeTabCoexistence = bindNativeTabCoexistence(dom, this.pageAbort.signal, {
      onSelectNativeReadmeTab: () => {
        if (this.context && !isDefaultTarget(this.activeFilePath, this.activeFileRef, this.context)) {
          this.handleSelectDefaultReadme();
        }
      },
      onSelectNativeNonReadmeTab: () => {
        // User clicked native License / Code of conduct / Security tab
        this.fetchAbort?.abort();
        this.ui?.hideCustomViewerForNativeNonReadmeTab();
        this.router?.clearInlineQuerySilently();
        if (this.context) {
          this.activeFilePath = this.context.defaultReadmePath;
          this.activeFileRef = this.context.ref;
        }
      },
    });

    bindMarkdownLinkInterception(this.win, dom.overviewRoot, this.pageAbort.signal, {
      getContext: () => this.context,
      getActiveFile: () => ({ path: this.activeFilePath, ref: this.activeFileRef }),
      onHashLink: (hash) => {
        const activeViewer = this.ui?.getActiveViewerElement();
        if (!activeViewer || !scrollToMarkdownAnchor(activeViewer, this.doc, hash)) {
          return false;
        }
        const currentRoute = this.router?.getCurrentRoute();
        if (currentRoute && this.router) {
          this.router.navigate({ ...currentRoute, hash }, { mode: 'push' });
        }
        return true;
      },
      onSameFileHashRoute: (route) => {
        const activeViewer = this.ui?.getActiveViewerElement();
        if (activeViewer) {
          scrollToMarkdownAnchor(activeViewer, this.doc, route.hash);
        }
        this.router?.navigate(route, { mode: 'push' });
      },
      onMarkdownRoute: (route, blobUrl) => {
        void this.applyRoute(route, {
          updateHistory: true,
          historyMode: 'push',
          explicitDefault: route.isDefault ? true : undefined,
          fallbackBlobUrl: blobUrl,
        });
      },
    });

    const urlRoute = forcedRoute ?? this.router.getCurrentRoute();
    if (!urlRoute.isDefault) {
      void this.applyRoute(urlRoute, { updateHistory: false });
    } else if (this.settings.autoSwitch && !this.router.hasUserExplicitlyChosenDefault()) {
      const preferredEntry = findPreferredAutoSwitchTarget(detected, this.settings.preferredLanguages);
      if (preferredEntry) {
        const autoRoute: RouteTarget = {
          path: preferredEntry.path,
          ref: preferredEntry.ref,
          hash: urlRoute.hash,
          isDefault: false,
        };
        void this.applyRoute(autoRoute, {
          updateHistory: true,
          historyMode: 'replace',
          autoSwitched: true,
        });
      }
    }
  }

  private handleSelectDefaultReadme(): void {
    if (!this.context) return;
    const route: RouteTarget = {
      path: this.context.defaultReadmePath,
      ref: this.context.ref,
      hash: '',
      isDefault: true,
    };
    void this.applyRoute(route, {
      updateHistory: true,
      historyMode: 'push',
      explicitDefault: true,
    });
  }

  private handleSelectLocalizedReadme(entry: LocalizedReadmeEntry): void {
    if (!this.context) return;
    const route: RouteTarget = {
      path: entry.path,
      ref: entry.ref,
      hash: '',
      isDefault: false,
    };
    void this.applyRoute(route, {
      updateHistory: true,
      historyMode: 'push',
    });
  }

  private async applyRoute(
    route: RouteTarget,
    options: {
      updateHistory: boolean;
      historyMode?: 'push' | 'replace';
      explicitDefault?: boolean;
      autoSwitched?: boolean;
      fallbackBlobUrl?: string;
    },
  ): Promise<void> {
    if (!this.context || !this.ui) return;

    this.fetchAbort?.abort();

    // Always ensure GitHub's native README tab state is active in React so header controls
    // (`Outline ≡`, `Edit ✏️`, `Copilot` inside `readmeHeaderSlot`) remain mounted even when
    // switching directly from `MIT license` / `Security` -> `README (JA)`.
    this.nativeTabCoexistence?.ensureNativeReadmePanelSelected();

    if (route.isDefault) {
      this.activeFilePath = this.context.defaultReadmePath;
      this.activeFileRef = this.context.ref;
      this.ui.showDefaultMarkdown();
      this.ui.setActiveFile({
        context: this.context,
        path: this.context.defaultReadmePath,
        ref: this.context.ref,
        isDefault: true,
      });

      if (options.updateHistory) {
        this.router?.navigate(route, {
          mode: options.historyMode ?? 'push',
          explicitDefault: options.explicitDefault,
        });
      }

      if (route.hash) {
        scrollToMarkdownAnchor(this.ui.getActiveViewerElement(), this.doc, route.hash);
      }
      return;
    }

    const abortController = new AbortController();
    this.fetchAbort = abortController;
    const snapshotContext = this.context;
    const snapshotUi = this.ui;

    snapshotUi.setLoading(true);

    try {
      const { element } = await this.fetcher.fetchMarkdownElement(
        {
          context: snapshotContext,
          path: route.path,
          ref: route.ref,
          signal: abortController.signal,
          origin: this.win.location.origin,
        },
        this.doc,
      );

      if (abortController.signal.aborted || this.ui !== snapshotUi) {
        return;
      }

      this.activeFilePath = route.path;
      this.activeFileRef = route.ref;

      snapshotUi.setLoading(false);
      snapshotUi.renderCustomMarkdown(element);
      snapshotUi.setActiveFile({
        context: snapshotContext,
        path: route.path,
        ref: route.ref,
        isDefault: false,
      });

      if (options.updateHistory) {
        this.router?.navigate(route, {
          mode: options.historyMode ?? 'push',
          autoSwitched: options.autoSwitched,
        });
      }

      if (route.hash) {
        scrollToMarkdownAnchor(element, this.doc, route.hash);
      }
    } catch (err) {
      if (abortController.signal.aborted) {
        return;
      }
      snapshotUi.setLoading(false);

      if (options.fallbackBlobUrl) {
        this.win.location.assign(options.fallbackBlobUrl);
      } else {
        console.warn('[README Switcher for GitHub] Failed to load inline Markdown:', err);
      }
    }
  }

  private teardownPageMount(): void {
    this.fetchAbort?.abort();
    this.fetchAbort = null;

    this.pageAbort?.abort();
    this.pageAbort = null;

    this.router?.destroy();
    this.router = null;

    this.ui?.destroy();
    this.ui = null;

    this.nativeTabCoexistence = null;
    this.context = null;
    this.mountedOverviewRoot = null;
    this.mountedPathname = '';
    this.mountedRef = '';
  }
}

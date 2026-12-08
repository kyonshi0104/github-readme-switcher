import { ReadmeExtensionController } from '../../core/controller.js';
import { loadSettings, subscribeSettings } from '../../platform/storage.js';

const GLOBAL_GUARD_KEY = '__ghReadmeSwitcherActive__';

function bootstrap(): void {
  const win = window as unknown as Record<string, unknown>;
  if (win[GLOBAL_GUARD_KEY]) {
    return;
  }
  win[GLOBAL_GUARD_KEY] = true;

  const controller = new ReadmeExtensionController({
    getSettings: loadSettings,
    subscribeSettings,
  });

  void controller.start();
}

bootstrap();

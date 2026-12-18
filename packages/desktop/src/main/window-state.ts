import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, type BrowserWindow, type Rectangle, screen } from 'electron';

interface WindowState {
  bounds: Rectangle;
  maximized: boolean;
}

const DEFAULT: WindowState = {
  bounds: { x: 0, y: 0, width: 1280, height: 820 },
  maximized: false,
};

const file = () => join(app.getPath('userData'), 'window-state.json');

/** The last size and position, if it is still on a connected display. */
export function loadWindowState(): WindowState & { centered: boolean } {
  try {
    const state = JSON.parse(readFileSync(file(), 'utf8')) as WindowState;
    const { bounds } = state;
    const visible = screen.getAllDisplays().some(({ workArea }) => {
      return (
        bounds.x < workArea.x + workArea.width &&
        bounds.x + bounds.width > workArea.x &&
        bounds.y < workArea.y + workArea.height &&
        bounds.y + bounds.height > workArea.y
      );
    });
    if (visible && bounds.width >= 600 && bounds.height >= 400)
      return { ...state, centered: false };
  } catch {
    // first run, or an unreadable file: use the defaults
  }
  return { ...DEFAULT, centered: true };
}

/** Saves size and position when the window closes. */
export function trackWindowState(window: BrowserWindow): void {
  window.on('close', () => {
    const state: WindowState = {
      bounds: window.getNormalBounds(),
      maximized: window.isMaximized(),
    };
    try {
      writeFileSync(file(), JSON.stringify(state));
    } catch {
      // not worth failing the close over
    }
  });
}

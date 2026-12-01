/// <reference types="vite/client" />
import type { EasyWriteAPI } from '../electron/preload';

declare global {
  interface Window {
    easywrite: EasyWriteAPI;
  }
}

export {};

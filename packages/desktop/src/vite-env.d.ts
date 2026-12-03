/// <reference types="vite/client" />
import type React from 'react';
import type { EasyWriteAPI } from '../electron/preload';

export interface ElectronWebviewElement extends HTMLElement {
  src: string;
  partition: string;
  allowpopups?: boolean;
  loadURL: (url: string) => Promise<void>;
  getURL: () => string;
  getTitle: () => string;
  getWebContentsId: () => number;
  reload: () => void;
  goBack: () => void;
  goForward: () => void;
  canGoBack: () => boolean;
  canGoForward: () => boolean;
  stop: () => void;
}

declare global {
  interface Window {
    easywrite: EasyWriteAPI;
  }

  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<
        React.HTMLAttributes<ElectronWebviewElement> & {
          src?: string;
          partition?: string;
          allowpopups?: string | boolean;
          useragent?: string;
        },
        ElectronWebviewElement
      >;
    }
  }
}

export {};

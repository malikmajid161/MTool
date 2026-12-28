import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import type { ProgressEvent } from '../../contracts/evidence';

afterEach(cleanup);
if(typeof window!=='undefined')Object.defineProperty(window, 'matchMedia', { writable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });

export class EventStream {
  static instances: EventStream[] = [];
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  close = vi.fn();
  constructor(public url: string) { EventStream.instances.push(this); }
  emit(event: ProgressEvent) { this.onmessage?.({ data: JSON.stringify(event) }); }
}
Object.defineProperty(globalThis, 'EventSource', { configurable: true, writable: true, value: EventStream });
beforeEach(() => { EventStream.instances = []; });

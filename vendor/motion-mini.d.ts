// Type declarations for the pre-built vendor/motion-mini.js so `npm run typecheck` need not check the minified bundle. Dev-only; not packaged.
export const animate: (target: any, keyframes: any, options?: any) => any;
export const spring: any;
export const stagger: (duration?: number, options?: { startDelay?: number; from?: any; ease?: any }) => (index: number, total: number) => number;

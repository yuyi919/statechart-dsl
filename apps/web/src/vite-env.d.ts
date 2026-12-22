/// <reference types="vite/client" />

declare module "*.sc?raw" {
  const src: string
  export default src
}

declare module "*.mmd?raw" {
  const src: string
  export default src
}

declare const __CHECKOUT_SOURCE__: string

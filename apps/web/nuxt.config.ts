const siteUrl = (process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '');
const defaultTitle = 'SEREIN | Beauty & wellness studio in Bangkok';
const defaultDescription =
  'SEREIN is a premium beauty and wellness studio in Bangkok offering considered facial, massage and body rituals, plus a curated collection of skincare and home rituals.';

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: false },
  // Netlify deploys the SPA shell as static files and routes /api/* to the API function.
  // Set NUXT_SPA=true for that build; local development keeps SSR on.
  ssr: process.env.NUXT_SPA !== 'true',
  telemetry: false,
  css: [
    '@fontsource/instrument-serif/400.css',
    '@fontsource/instrument-serif/400-italic.css',
    '@fontsource/ibm-plex-sans/400.css',
    '@fontsource/ibm-plex-sans/500.css',
    '@fontsource/ibm-plex-sans/600.css',
    '@fontsource/ibm-plex-sans-thai/400.css',
    '@fontsource/ibm-plex-sans-thai/500.css',
    '@fontsource/ibm-plex-sans-thai/600.css',
    '@fontsource/ibm-plex-mono/400.css',
    '@fontsource/ibm-plex-mono/500.css',
    '~/assets/css/main.css',
    '~/assets/css/atelier.css',
    '~/assets/css/motion.css',
  ],
  app: {
    pageTransition: { name: 'page', mode: 'out-in' },
    head: {
      htmlAttrs: { lang: 'en' },
      titleTemplate: '%s · SEREIN',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#0c1712' },
        { name: 'description', content: defaultDescription },
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'SEREIN' },
        { property: 'og:locale', content: 'en_US' },
        { property: 'og:title', content: defaultTitle },
        { property: 'og:description', content: defaultDescription },
        { property: 'og:url', content: siteUrl },
        { property: 'og:image', content: `${siteUrl}/og-image.jpg` },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { property: 'og:image:alt', content: 'SEREIN storefront and studio imagery' },
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: defaultTitle },
        { name: 'twitter:description', content: defaultDescription },
        { name: 'twitter:image', content: `${siteUrl}/og-image.jpg` },
        { name: 'application-name', content: 'SEREIN' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'preconnect', href: 'https://images.unsplash.com' },
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'apple-touch-icon', href: '/icons/apple-touch-180.png', sizes: '180x180' },
      ],
    },
  },
  runtimeConfig: {
    apiInternal: process.env.NUXT_API_INTERNAL_URL || 'http://localhost:3001',
    public: {
      apiBase: '/api/v1',
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000',
    },
  },
  typescript: {
    strict: true,
    typeCheck: false,
  },
  vite: {
    build: { target: 'es2022' },
  },
});

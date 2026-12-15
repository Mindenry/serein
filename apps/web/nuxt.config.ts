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
    '~/assets/css/main.css',
  ],
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      titleTemplate: '%s · SEREIN',
      meta: [
        { charset: 'utf-8' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#F7F5F0' },
        {
          name: 'description',
          content:
            'SEREIN is a premium beauty and wellness studio in Bangkok offering considered facial, massage and body rituals, plus a curated collection of skincare and home rituals.',
        },
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'SEREIN' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'preconnect', href: 'https://images.unsplash.com' },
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

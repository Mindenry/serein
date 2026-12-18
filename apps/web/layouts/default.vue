<script setup lang="ts">
const { data: business } = await useSiteBusiness();
const config = useRuntimeConfig();
const siteUrl = String(config.public.siteUrl).replace(/\/$/, '');

const ldScripts = computed(() => {
  const salon = {
    '@context': 'https://schema.org',
    '@type': 'BeautySalon',
    '@id': `${siteUrl}/#business`,
    name: business.value?.name ?? 'SEREIN',
    image: `${siteUrl}/og-image.jpg`,
    url: `${siteUrl}/`,
    telephone: business.value?.phone ?? undefined,
    email: business.value?.email ?? undefined,
    priceRange: '฿฿',
    address: business.value?.address
      ? {
          '@type': 'PostalAddress',
          streetAddress: business.value.address,
          addressLocality: 'Bangkok',
          addressCountry: 'TH',
        }
      : undefined,
    openingHoursSpecification: {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      opens: '10:00',
      closes: '20:00',
    },
  };

  const website = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    url: `${siteUrl}/`,
    name: 'SEREIN',
    publisher: { '@id': `${siteUrl}/#business` },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${siteUrl}/shop?search={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };

  return [salon, website].map((data) => ({ type: 'application/ld+json' as const, innerHTML: JSON.stringify(data) }));
});

useHead({ script: ldScripts });
</script>

<template>
  <div>
    <a href="#main-content" class="skip-link">Skip to content</a>
    <SiteHeader />
    <main id="main-content" tabindex="-1">
      <slot />
    </main>
    <SiteFooter />
  </div>
</template>

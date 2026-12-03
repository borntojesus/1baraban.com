<script setup lang="ts">
useSeoMeta({
  titleTemplate: '%s · 1baraban',
  title: 'Independent iGaming Reviews',
  description: 'Find a gambling site you can actually trust. Independent reviews, public methodology, AI concierge. EU + global.',
  ogType: 'website',
  ogSiteName: '1baraban',
  twitterCard: 'summary_large_image',
  ogImage: { url: 'https://1baraban.com/og.png', width: 1200, height: 630, alt: '1baraban, independent iGaming reviews' },
  twitterImage: 'https://1baraban.com/og.png',
})

useSchemaOrg([
  defineOrganization({
    name: '1baraban',
    url: 'https://1baraban.com',
    logo: 'https://1baraban.com/brand/logo-on-light.png',
    description: 'Independent iGaming review platform covering casinos, sportsbooks, poker, slots.',
  }),
  defineWebSite({
    name: '1baraban',
    description: 'Independent iGaming reviews with public methodology and AI concierge.',
  }),
])

// Initialise theme on mount (no SSR flash because layout sets data-theme on html via cookie)
onMounted(() => {
  const { initTheme } = useTheme()
  initTheme()
})
</script>

<template>
  <a href="#main" class="skip-link">Skip to content</a>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <ClientOnly>
    <AgeGateModal />
    <AIConciergeLauncher />
  </ClientOnly>
</template>

<template>
  <UDashboardPanel id="not-found">
    <template #header>
      <ConsoleTitleBar :title="$t('common.title.page_not_found')" icon="i-material-symbols-search-off" />
    </template>

    <template #body>
      <p class="text-sm text-muted">{{ $t("common.message.page_not_found") }}</p>
    </template>
  </UDashboardPanel>
</template>

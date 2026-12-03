<script setup lang="ts">
import { Layers, ShieldCheck, BookOpen, ExternalLink, ShieldAlert } from 'lucide-vue-next'
// Prerender date, carried in the payload so hydration on a later day matches.
const built = useState('footer-built', () => new Date().toISOString().slice(0, 10))
const year = computed(() => built.value.slice(0, 4))
</script>

<template>
  <footer class="site-footer">
    <div class="container-page footer-inner">
      <div class="footer-grid">
        <div class="footer-brand">
          <BrandMark size="md" />
          <p class="footer-tagline">Independent iGaming reviews. Public methodology. AI concierge.</p>
          <p class="footer-rg-tagline mono"><ShieldAlert :size="16" aria-hidden="true" />18+ · Gamble responsibly · BeGambleAware.org</p>
        </div>

        <div class="footer-col">
          <h3 class="col-title"><Layers :size="14" aria-hidden="true" />Verticals</h3>
          <NuxtLink to="/online-casinos" class="footer-link">Online casinos</NuxtLink>
          <NuxtLink to="/sports-betting" class="footer-link">Sports betting</NuxtLink>
          <NuxtLink to="/poker" class="footer-link">Poker</NuxtLink>
          <NuxtLink to="/slots" class="footer-link">Slots</NuxtLink>
        </div>

        <div class="footer-col">
          <h3 class="col-title"><ShieldCheck :size="14" aria-hidden="true" />Trust</h3>
          <NuxtLink to="/methodology" class="footer-link">Methodology</NuxtLink>
          <NuxtLink to="/about" class="footer-link">About 1baraban</NuxtLink>
          <NuxtLink to="/affiliate-disclosure" class="footer-link">Affiliate disclosure</NuxtLink>
          <NuxtLink to="/responsible-gambling" class="footer-link">Responsible gambling</NuxtLink>
          <NuxtLink to="/privacy" class="footer-link">Privacy</NuxtLink>
          <NuxtLink to="/contact" class="footer-link">Contact</NuxtLink>
          <button type="button" class="footer-link footer-button" data-consent-open>Cookie settings</button>
        </div>

        <div class="footer-col">
          <h3 class="col-title"><BookOpen :size="14" aria-hidden="true" />Resources</h3>
          <a href="https://www.begambleaware.org/" rel="noopener" target="_blank" class="footer-link">BeGambleAware<ExternalLink :size="12" aria-hidden="true" /></a>
          <a href="https://www.gamcare.org.uk/" rel="noopener" target="_blank" class="footer-link">GamCare<ExternalLink :size="12" aria-hidden="true" /></a>
          <a href="https://www.gamblingcommission.gov.uk/" rel="noopener" target="_blank" class="footer-link">UKGC<ExternalLink :size="12" aria-hidden="true" /></a>
          <a href="https://www.mga.org.mt/" rel="noopener" target="_blank" class="footer-link">MGA<ExternalLink :size="12" aria-hidden="true" /></a>
        </div>
      </div>

      <ComplianceResponsibleGamblingBlock />

      <div class="footer-bottom">
        <span class="footer-copy mono">© {{ year }} 1baraban</span>
        <span class="footer-meta mono">v0.1.0 · methodology v2.4 · last updated {{ built }}</span>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.site-footer {
  background: var(--bg-secondary);
  border-top: 1px solid var(--border);
  padding: var(--space-16) 0 var(--space-8);
  margin-top: var(--space-24);
}
.footer-inner {
  display: flex;
  flex-direction: column;
  gap: var(--space-12);
}
.footer-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: var(--space-10);
}
@media (min-width: 768px) {
  .footer-grid { grid-template-columns: 2fr 1fr 1fr 1fr; gap: var(--space-8); }
}
.footer-brand { max-width: 360px; }
.footer-tagline {
  margin-top: var(--space-4);
  color: var(--text-secondary);
  line-height: 1.55;
  font-size: var(--text-sm);
}
.footer-rg-tagline {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-3);
  color: var(--text-tertiary);
  font-size: 12px;
  letter-spacing: 0.02em;
}
.footer-col {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.col-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-tertiary);
  margin-bottom: var(--space-2);
}
.footer-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--text-sm);
  color: var(--text-secondary);
  padding: 4px 0;
  transition: color var(--duration-fast) var(--ease-out);
}
.footer-link:hover { color: var(--accent-primary); }
.footer-bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-top: 1px solid var(--border);
  padding-top: var(--space-6);
  flex-wrap: wrap;
  gap: var(--space-3);
}
.footer-copy, .footer-meta {
  font-size: 12px;
  color: var(--text-tertiary);
}
.footer-button { background: none; border: 0; padding: 0; cursor: pointer; font: inherit; text-align: left; }
</style>

'use client';

import { FileText, Info, LifeBuoy, ScrollText, Shield, Smartphone } from 'lucide-react';
import { SettingsCard, SettingsLinkRow, SettingsRow, SettingsSection } from './ui';

export function AboutSection({ appVersion }: { appVersion: string }) {
  return (
    <SettingsSection
      id="about"
      title="About Sharable"
      description="Learn more about Sharable, our policies, and how to get help."
    >
      <SettingsCard className="divide-y divide-border">
        <SettingsLinkRow icon={Info} title="About us" href="/about" />
        <SettingsLinkRow icon={ScrollText} title="Community guidelines" href="/community-guidelines" />
        <SettingsLinkRow icon={Shield} title="Privacy policy" href="/privacy-policy" />
        <SettingsLinkRow icon={FileText} title="Terms of service" href="/terms-of-service" />
        <SettingsLinkRow icon={LifeBuoy} title="Help & support" href="/contact" />
        <SettingsRow
          icon={Smartphone}
          title="App version"
          description="Sharable for web"
          control={
            <span className="rounded-full bg-muted px-2.5 py-1 font-mono text-xs text-muted-foreground">
              v{appVersion}
            </span>
          }
        />
      </SettingsCard>
    </SettingsSection>
  );
}

import {
  EnvironmentInjector,
  Injectable,
  createEnvironmentInjector,
  inject,
  signal,
} from '@angular/core';
import type { JiraCredentials } from '../models/domain';
import { JiraIntegrationService } from './jira-integration.service';
import { SettingsService } from './settings.service';

/**
 * Tests a Jira connection with credentials that may not be saved yet (settings' **Test
 * connection**). JiraIntegrationService reads the saved credentials, so this gives a short-lived
 * copy of it its own SettingsService that holds only the credentials to test.
 */
@Injectable({ providedIn: 'root' })
export class JiraConnection {
  private readonly injector = inject(EnvironmentInjector);

  /** The display name `/myself` reports for `credentials`. */
  async displayName(credentials: JiraCredentials): Promise<string> {
    const scoped = createEnvironmentInjector(
      [
        { provide: SettingsService, useValue: { credentials: signal(credentials).asReadonly() } },
        JiraIntegrationService,
      ],
      this.injector,
    );
    try {
      const user = await scoped.get(JiraIntegrationService).getCurrentUser();
      return user.displayName;
    } finally {
      scoped.destroy();
    }
  }
}

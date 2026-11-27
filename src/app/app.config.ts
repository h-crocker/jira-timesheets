import { ApplicationConfig, provideBrowserGlobalErrorListeners, isDevMode } from '@angular/core';
import { provideRouter } from '@angular/router';
import { JIRA_RELAY_URL } from './services/jira-integration.service';

const routes = [
  { path: '', loadComponent: () => import('./pages/home/home-page').then((m) => m.HomePage) },
  {
    path: 'schedule',
    loadComponent: () => import('./pages/schedule/schedule-page').then((m) => m.SchedulePage),
  },
  {
    path: 'week/:weekKey/timesheet',
    loadComponent: () => import('./pages/wizard/wizard-page').then((m) => m.WizardPage),
  },
  ...(isDevMode()
    ? [
        {
          path: 'dev/calendar',
          loadComponent: () =>
            import('./pages/dev-calendar/dev-calendar-page').then((m) => m.DevCalendarPage),
        },
      ]
    : []),
];

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    // Jira Cloud rejects cross-origin browser calls, so go through the relay `ng serve` provides.
    { provide: JIRA_RELAY_URL, useFactory: () => `${window.location.origin}/jira-relay` },
  ],
};

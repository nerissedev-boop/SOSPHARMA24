/**
 * Outils de test (Jest + React Native Testing Library) : fournisseurs de l'app
 * (cache de requêtes neuf, thème forcé, zone sûre). Jamais importé par l'app.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FournisseurTheme, type NomTheme } from '../../theme/Theme';

const METRIQUES = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

/**
 * Fuseau où il est midi passé à cet instant (Etc/GMT-3 = UTC+3) : une heure de jour sans fausse
 * horloge, que les minuteurs de React Query et de la démo n'aiment pas.
 */
export function fuseauOuIlEstMidi(maintenant = new Date()): string {
  const decalage = ((12 - maintenant.getUTCHours() + 36) % 24) - 12;
  if (decalage === 0) return 'UTC';
  return decalage > 0 ? `Etc/GMT-${decalage}` : `Etc/GMT+${-decalage}`;
}

export function creerClientTest(): QueryClient {
  // gcTime infini aussi pour les mutations : sinon chacune laisse un minuteur de 5 min qui empêche Jest de s'arrêter.
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity, staleTime: Infinity },
      mutations: { retry: false, gcTime: Infinity },
    },
  });
}

/** `theme: 'auto'` : le thème suit l'heure (dans `fuseau`) et l'apparence du téléphone, comme dans l'app. */
export async function rendre(element: ReactElement, options: { theme?: NomTheme | 'auto'; fuseau?: string; client?: QueryClient } = {}) {
  const client = options.client ?? creerClientTest();
  const theme = options.theme ?? 'jour';
  return {
    client,
    ...(await render(
      <SafeAreaProvider initialMetrics={METRIQUES}>
        <QueryClientProvider client={client}>
          <FournisseurTheme forcer={theme === 'auto' ? undefined : theme} fuseau={options.fuseau}>{element}</FournisseurTheme>
        </QueryClientProvider>
      </SafeAreaProvider>,
    )),
  };
}

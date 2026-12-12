import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, AppState, Platform, Text, type AppStateStatus, type HostInstance } from 'react-native';

import { ABSENCE_MIN_APPEL_MS, ABSENCE_MIN_TRAJET_MS, appliquerLangue, useVisite } from '@/commun/lib';
import { rendre } from '@/commun/lib/tests/rendu';
import { useReservesBas } from '@/commun/ui/reserveBas';

import * as api from '../api';
import { VerificationVisite } from '../composants/VerificationVisite';

let mockChemin = '/';
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
  usePathname: () => mockChemin,
  useIsFocused: () => true,
}));

const PHARMACIE = { id: 'ph_0142', nom: 'Pharmacie de la Paix' };

const ecran = (
  <VerificationVisite>
    <Text testID="contenu">Accueil</Text>
  </VerificationVisite>
);

beforeEach(() => {
  mockChemin = '/';
  useVisite.setState({ enCours: null, aDemander: null, dejaDemandees: {} });
  useReservesBas.setState({ elements: {} });
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('Suivi de visite', () => {
  it('appel : demande au retour après une vraie absence, une seule fois par jour', () => {
    const depart = Date.now();
    useVisite.getState().commencer(PHARMACIE, 'appel', depart);
    useVisite.getState().retourDansLApp(depart + ABSENCE_MIN_APPEL_MS);
    expect(useVisite.getState().aDemander).toMatchObject({ id: 'ph_0142', moyen: 'appel' });

    useVisite.getState().terminer();
    useVisite.getState().commencer(PHARMACIE, 'appel', depart + 60_000);
    expect(useVisite.getState().enCours).toBeNull();
  });

  it('appel : rien après une absence trop courte (composeur refermé)', () => {
    const depart = Date.now();
    useVisite.getState().commencer(PHARMACIE, 'appel', depart);
    useVisite.getState().retourDansLApp(depart + 3_000);
    expect(useVisite.getState().aDemander).toBeNull();
    expect(useVisite.getState().enCours).toBeNull();
  });

  it('trajet : rien avant 5 min d’absence, la question ensuite', () => {
    const depart = Date.now();
    useVisite.getState().commencer(PHARMACIE, 'trajet', depart);
    useVisite.getState().retourDansLApp(depart + ABSENCE_MIN_TRAJET_MS - 1_000);
    expect(useVisite.getState().aDemander).toBeNull();

    useVisite.getState().commencer(PHARMACIE, 'trajet', depart);
    useVisite.getState().retourDansLApp(depart + ABSENCE_MIN_TRAJET_MS);
    expect(useVisite.getState().aDemander).toMatchObject({ id: 'ph_0142', moyen: 'trajet' });
  });

  it('trajet : un temps de trajet estimé plus long que 5 min devient le seuil', () => {
    const depart = Date.now();
    useVisite.getState().commencer(PHARMACIE, 'trajet', depart, 12);
    useVisite.getState().retourDansLApp(depart + 8 * 60_000);
    expect(useVisite.getState().aDemander).toBeNull();

    useVisite.getState().commencer(PHARMACIE, 'trajet', depart, 12);
    useVisite.getState().retourDansLApp(depart + 12 * 60_000);
    expect(useVisite.getState().aDemander).toMatchObject({ moyen: 'trajet', trajetMin: 12 });
  });

  it('un nouvel appel efface la question restée en suspens', () => {
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() } });
    useVisite.getState().commencer({ id: 'ph_0163', nom: 'Pharmacie des Oliviers' });
    expect(useVisite.getState().aDemander).toBeNull();
    expect(useVisite.getState().enCours?.id).toBe('ph_0163');
  });
});

describe('Question au retour d’un appel', () => {
  it('apparaît en bas sans masquer le reste, annoncée à VoiceOver, et se ferme sur « Oui »', async () => {
    // Plusieurs composants écoutent le retour au premier plan (dont l'horloge du thème) : on les prévient tous.
    const ecouteurs: ((etat: AppStateStatus) => void)[] = [];
    const ecouteur = (etat: AppStateStatus) => ecouteurs.forEach((r) => r(etat));
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, rappel) => {
      ecouteurs.push(rappel as (etat: AppStateStatus) => void);
      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    await rendre(ecran);
    useVisite.setState({ enCours: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() - ABSENCE_MIN_APPEL_MS } });

    await act(async () => {
      ecouteur('background');
      ecouteur('active');
    });
    expect(screen.getByText('Pharmacie de la Paix a répondu ?')).toBeTruthy();
    expect(screen.getByTestId('contenu')).toBeTruthy();
    expect(AccessibilityInfo.announceForAccessibilityWithOptions).toHaveBeenCalledWith('Pharmacie de la Paix a répondu ?', { queue: true });
    expect(screen.getByRole('button', { name: 'Oui, la pharmacie a répondu' })).toBeTruthy();
    // Deux réponses seulement après un appel.
    expect(screen.queryByTestId('visite-pas-encore')).toBeNull();
    await fireEvent.press(screen.getByTestId('visite-oui'));
    expect(useVisite.getState().aDemander).toBeNull();
    expect(screen.queryByTestId('question-visite')).toBeNull();
  });

  it('se pose au-dessus de la barre d’onglets (ou du pied fixe) mesurée dans la fenêtre', async () => {
    // Barre d'onglets dont le haut est à 760 dans une fenêtre de 844 : 84 de haut.
    const barre = { measureInWindow: (rappel: (x: number, y: number, l: number, h: number) => void) => rappel(0, 760, 390, 84) };
    useReservesBas.setState({ elements: { onglets: { current: barre as unknown as HostInstance } } });
    await rendre(ecran);
    const racine = screen.getByTestId('contenu').parent?.parent;
    if (!racine) throw new Error('racine introuvable');
    await fireEvent(racine, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } } });
    await act(async () => useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() } }));
    const position = await screen.findByTestId('question-visite');
    // 84 de barre + 12 d'écart ; rien en haut de l'écran (en-tête et bouton retour restent libres).
    expect(position.parent?.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ bottom: 96 })]));
    expect(position.parent?.props.style).not.toEqual(expect.arrayContaining([expect.objectContaining({ top: expect.any(Number) })]));
  });

  it('annoncée aussi à TalkBack, la région « live » ne suffisant pas à son apparition', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    useVisite.setState({ aDemander: { id: 'ph_0177', nom: 'Pharmacie Saint-Michel', moyen: 'appel', depuis: Date.now() } });
    await rendre(ecran);
    expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith('Pharmacie Saint-Michel a répondu ?');
  });

  it('« Non » après un appel : signalement « autre », sans dire que la pharmacie était fermée', async () => {
    const envoi = jest.spyOn(api, 'envoyerSignalement');
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() } });
    await rendre(ecran);
    await fireEvent.press(screen.getByRole('button', { name: 'Non, pas de réponse' }));
    expect(useVisite.getState().aDemander).toBeNull();
    expect(envoi).toHaveBeenCalledWith('ph_0142', { motif: 'autre', precisions: 'Signalé depuis l’app : pas de réponse à un appel passé depuis l’app.' });
    // Pas de fenêtre de remerciement : le lecteur d'écran l'entend, l'écran reste libre.
    await waitFor(() =>
      expect(AccessibilityInfo.announceForAccessibilityWithOptions).toHaveBeenCalledWith(
        'Votre signalement a été envoyé. Nous vérifions cette pharmacie.',
        { queue: true },
      ),
    );
  });

  it('les précisions partent en français même si l’app est en anglais (le back-office est en français)', async () => {
    const envoi = jest.spyOn(api, 'envoyerSignalement');
    appliquerLangue('en');
    try {
      useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'trajet', depuis: Date.now() } });
      await rendre(ecran);
      expect(screen.getByText('Was Pharmacie de la Paix open?')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('visite-non'));
      expect(envoi).toHaveBeenCalledWith('ph_0142', { motif: 'fermee', precisions: 'Signalé depuis l’app : trouvée fermée après un trajet.' });
    } finally {
      appliquerLangue('fr');
    }
  });

  it('après un trajet : « était ouverte ? » et trois réponses ; « Non » signale une pharmacie fermée', async () => {
    const envoi = jest.spyOn(api, 'envoyerSignalement');
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'trajet', depuis: Date.now() } });
    await rendre(ecran);
    expect(screen.getByText('Pharmacie de la Paix était ouverte ?')).toBeTruthy();
    expect(screen.getByTestId('visite-oui')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pas encore' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('visite-non'));
    expect(envoi).toHaveBeenCalledWith('ph_0142', { motif: 'fermee', precisions: 'Signalé depuis l’app : trouvée fermée après un trajet.' });
  });

  it('« Pas encore » ferme la question sans rien envoyer', async () => {
    const envoi = jest.spyOn(api, 'envoyerSignalement');
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'trajet', depuis: Date.now() } });
    await rendre(ecran);
    await fireEvent.press(screen.getByTestId('visite-pas-encore'));
    expect(useVisite.getState().aDemander).toBeNull();
    expect(envoi).not.toHaveBeenCalled();
  });

  it('un appui sur le bandeau, hors des réponses, le ferme sans rien envoyer', async () => {
    const envoi = jest.spyOn(api, 'envoyerSignalement');
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() } });
    await rendre(ecran);
    await fireEvent.press(screen.getByText('Pharmacie de la Paix a répondu ?'));
    expect(useVisite.getState().aDemander).toBeNull();
    expect(envoi).not.toHaveBeenCalled();
  });

  it('s’efface au premier toucher ailleurs, sans rien envoyer', async () => {
    const envoi = jest.spyOn(api, 'envoyerSignalement');
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() } });
    await rendre(ecran);
    await fireEvent(screen.getByTestId('contenu'), 'touchStart');
    expect(useVisite.getState().aDemander).toBeNull();
    expect(envoi).not.toHaveBeenCalled();
  });

  it('s’efface au changement d’écran', async () => {
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() } });
    await rendre(ecran);
    mockChemin = '/garde';
    // Nouveau rendu de la racine, comme quand la navigation change d'écran.
    await act(async () => useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() + 1 } }));
    expect(useVisite.getState().aDemander).toBeNull();
  });

  it('s’efface seule après 20 s', async () => {
    jest.useFakeTimers();
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() } });
    await rendre(ecran);
    await act(async () => jest.advanceTimersByTime(20_000));
    expect(useVisite.getState().aDemander).toBeNull();
  });

  it('reste tant qu’un lecteur d’écran est actif : il met plus de temps à l’atteindre', async () => {
    jest.useFakeTimers();
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    useVisite.setState({ aDemander: { ...PHARMACIE, moyen: 'appel', depuis: Date.now() } });
    await rendre(ecran);
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(screen.getByTestId('question-visite')).toBeTruthy();
  });
});

import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as ReactNative from 'react-native';
import { AccessibilityInfo } from 'react-native';

import { reglerDemo } from '@/commun/api';
import { usePreferences, useSession } from '@/commun/lib';
import { fuseauOuIlEstMidi, rendre } from '@/commun/lib/tests/rendu';
import { jetonsJour, jetonsNuit } from '@/commun/theme/jetons';

import * as api from '../api';
import Accueil from '../ecrans/Accueil';

const mockRouteur = { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouteur,
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
}));

describe('Accueil', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSession.setState({ position: { latitude: 5.36, longitude: -3.98 } });
  });

  it('jour : la plus proche sous le bandeau, la recherche juste dessous, puis 5 lignes au plus', async () => {
    await rendre(<Accueil />);
    expect(await screen.findByTestId('bloc-plus-proche')).toBeTruthy();
    expect(screen.getAllByTestId('bloc-plus-proche')).toHaveLength(1);
    expect(screen.getByTestId('champ-recherche-accueil')).toBeTruthy();
    expect(screen.getAllByTestId(/^ligne-ph_[a-z0-9]+$/)).toHaveLength(5);
  });

  it('jour : un filtre garde l’ancienne liste et la plus proche à l’écran le temps de la réponse, puis annonce le résultat', async () => {
    const annonce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
    usePreferences.setState({ filtreRapide: 'toutes' });
    await rendre(<Accueil />);
    await screen.findByTestId('bloc-plus-proche');
    const lignesAvant = screen.getAllByTestId(/^ligne-ph_[a-z0-9]+$/).length;
    reglerDemo({ latence: 300 });
    try {
      await fireEvent.press(screen.getByTestId('filtre-de-garde'));
      // Réponse en route : rien ne disparaît, pas de croix, « Appeler » reste là, et rien n'est encore annoncé.
      expect(screen.queryByTestId('chargement-filtre')).toBeNull();
      expect(screen.getByTestId('bloc-plus-proche')).toBeTruthy();
      expect(screen.getAllByTestId(/^ligne-ph_[a-z0-9]+$/)).toHaveLength(lignesAvant);
      expect(annonce).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(annonce).toHaveBeenCalledWith(expect.stringMatching(/^\d+ pharmacies? de garde\.( La plus proche\s: .+, (environ )?\d+,\d km\.)?$/), { queue: true }),
      );
      expect(annonce).toHaveBeenCalledTimes(1);
    } finally {
      reglerDemo({ latence: 0 });
      usePreferences.setState({ filtreRapide: 'toutes' });
      annonce.mockRestore();
    }
  });

  it('jour : un filtre dont la requête échoue n’annonce rien de faux', async () => {
    const annonce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
    usePreferences.setState({ filtreRapide: 'toutes' });
    await rendre(<Accueil />);
    await screen.findByTestId('bloc-plus-proche');
    const lecture = jest.spyOn(api, 'lireProches').mockRejectedValue(new Error('réseau coupé'));
    try {
      await fireEvent.press(screen.getByTestId('filtre-de-garde'));
      await waitFor(() => expect(lecture).toHaveBeenCalled());
      await act(async () => undefined);
      expect(annonce).not.toHaveBeenCalled();
    } finally {
      lecture.mockRestore();
      usePreferences.setState({ filtreRapide: 'toutes' });
      annonce.mockRestore();
    }
  });

  it('à midi, téléphone en apparence sombre : palette de nuit, mais la liste de jour reste', async () => {
    jest.spyOn(ReactNative, 'useColorScheme').mockReturnValue('dark');
    usePreferences.setState({ modeNuit: 'auto' });
    try {
      await rendre(<Accueil />, { theme: 'auto', fuseau: fuseauOuIlEstMidi() });
      expect(await screen.findByTestId('champ-recherche-accueil')).toBeTruthy();
      expect(screen.getByText(/pharmacies? ouvertes? autour de vous/)).toBeTruthy();
      expect(screen.queryByText(/Les pharmacies de garde passent en premier/)).toBeNull();
      expect(screen.queryByTestId('conseil-garde')).toBeNull();
      expect(screen.getByTestId('defilement-accueil').props.style).toEqual({ backgroundColor: jetonsNuit.fond });
    } finally {
      jest.restoreAllMocks();
    }
  });

  it('jour : sous les 5 lignes, « Voir les N pharmacies » ouvre la liste complète', async () => {
    await rendre(<Accueil />);
    const lien = await screen.findByTestId('voir-toutes');
    expect(lien).toHaveTextContent(/^Voir les \d+ pharmacies$/);
    expect(lien.props.accessibilityRole).toBe('link');
    await fireEvent.press(lien);
    expect(mockRouteur.push).toHaveBeenCalledWith('/pharmacies');
  });

  it('jour : la carte la plus proche dit qu’elle ouvre la fiche, les lignes portent un chevron', async () => {
    await rendre(<Accueil />);
    expect(await screen.findByTestId('bloc-plus-proche-lien-fiche')).toHaveTextContent('Horaires, repère et photo');
    expect(screen.getAllByTestId(/^ligne-ph_[a-z0-9]+-chevron$/, { includeHiddenElements: true })).toHaveLength(5);
  });

  it('jour : le titre donne l’état du moment, sans salutation ni raccourci vers la garde', async () => {
    await rendre(<Accueil />);
    expect(await screen.findByText(/pharmacies? ouvertes? autour de vous/)).toBeTruthy();
    expect(screen.queryByText(/Bonjour|Bonsoir/)).toBeNull();
    expect(screen.queryByTestId('carte-gardes')).toBeNull();
    expect(screen.getByText('Y aller')).toBeTruthy();
    expect(screen.queryByText('Itinéraire')).toBeNull();
  });

  it('pas de bouton de mode nuit dans le bandeau : la lune veut dire « garde », le réglage est dans Profil', async () => {
    await rendre(<Accueil />);
    expect(await screen.findByTestId('bandeau-accueil')).toBeTruthy();
    expect(screen.queryByTestId('bouton-mode')).toBeNull();
    expect(screen.queryByLabelText(/Passer en mode/)).toBeNull();
  });

  it.each([
    ['jour', jetonsJour.vert],
    ['nuit', jetonsNuit.vert],
  ] as const)('%s : glisser pour actualiser (roue verte), la roue s’arrête une fois rechargé', async (theme, vert) => {
    await rendre(<Accueil />, { theme });
    expect(await screen.findByTestId('bloc-plus-proche')).toBeTruthy();
    const controle = () => screen.getByTestId('defilement-accueil').props.refreshControl;
    expect(controle().props.tintColor).toBe(vert);
    await act(async () => controle().props.onRefresh());
    await waitFor(() => expect(controle().props.refreshing).toBe(false));
    expect(screen.getByTestId('bloc-plus-proche')).toBeTruthy();
  });

  it('nuit : l’heure en titre, une seule carte « la plus proche » de garde, le conseil au-dessus d’Appeler', async () => {
    await rendre(<Accueil />, { theme: 'nuit' });
    expect(await screen.findByTestId('bloc-plus-proche-statut-24', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByTestId('bloc-plus-proche')).toHaveLength(1);
    expect(screen.getByText(/^Il est .*Les pharmacies de garde passent en premier/)).toBeTruthy();
    expect(screen.getByTestId('conseil-garde')).toBeTruthy();
    expect(screen.queryByTestId('champ-recherche-accueil')).toBeNull();
  });
});

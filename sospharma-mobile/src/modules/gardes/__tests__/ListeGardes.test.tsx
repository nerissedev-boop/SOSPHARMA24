import { fireEvent, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, FlatList, Linking, Share } from 'react-native';

import { useSession } from '@/commun/lib';
import { rendre } from '@/commun/lib/tests/rendu';
import { jetonsJour, jetonsNuit } from '@/commun/theme/jetons';

import ListeGardes from '../ecrans/ListeGardes';

const mockRouteur = { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouteur,
  useLocalSearchParams: () => ({}),
}));

describe('Écran Pharmacies de garde', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useSession.setState({ position: { latitude: 5.36, longitude: -3.98 } });
  });

  it('jour : bandeau rouge foncé, nombre de gardes, la plus proche en grande carte', async () => {
    await rendre(<ListeGardes />);
    expect(await screen.findByText('6 pharmacies ouvertes cette nuit')).toBeTruthy();
    // Période du tour et date de confirmation en tête, dans le bandeau, comme sur la liste de l'Ordre.
    // Le mois du début n'apparaît que si le tour chevauche deux mois (« du sam. 31 oct. au sam. 7 nov. »).
    expect(screen.getByTestId('garde-periode')).toHaveTextContent(/^Tour du sam\. \d+( \p{L}+\.)? au sam\. \d+ \p{L}+\. · liste confirmée le \d+ \p{L}+\.$/u);
    expect(screen.getByTestId('bandeau-garde')).toHaveStyle({ backgroundColor: jetonsJour.bandeauGarde });
    // La même carte que sur l'Accueil : état, nom, distance, repère, puis Appeler et Y aller.
    // Position de la démo venue d'un import, pas relevée sur place : « ≈ » devant la distance et la marche.
    const carte = within(screen.getByTestId('bloc-garde-plus-proche'));
    expect(carte.getByText('La plus proche')).toBeTruthy();
    expect(carte.getByText('Pharmacie de la Paix')).toBeTruthy();
    expect(carte.getByText('De garde, ouverte toute la nuit')).toBeTruthy();
    expect(screen.getByTestId('bloc-garde-plus-proche-details')).toHaveTextContent(/^≈\s0,7 km · ≈\s\d+ min à pied$/);
    expect(screen.getByTestId('bloc-garde-plus-proche-repere')).toHaveTextContent('Rue des Jardins, Cocody Danga');
    expect(screen.getByTestId('bloc-garde-plus-proche-commune')).toHaveTextContent(/Cocody$/);
    // Le conseil, en texte simple, juste au-dessus d'Appeler ; puis la liste, avec les numéros.
    expect(carte.getByText('La nuit, appelez avant de vous déplacer.')).toBeTruthy();
    expect(screen.getByText('Pharmacie des Nations')).toBeTruthy();
    expect(screen.getAllByTestId(/^garde-ph_\w+-numero$/).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('garde-confirmee')).toBeNull();
  });

  it('la carte : « Appeler » lance l’appel, « Y aller » ouvre l’itinéraire, le reste ouvre la fiche', async () => {
    const ouvrirLien = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await rendre(<ListeGardes />);
    await screen.findByTestId('bloc-garde-plus-proche');
    await fireEvent.press(screen.getByRole('button', { name: 'Appeler Pharmacie de la Paix' }));
    expect(ouvrirLien).toHaveBeenCalledWith('tel:+2250123456789');
    await fireEvent.press(screen.getByRole('button', { name: 'Aller jusqu’à Pharmacie de la Paix' }));
    expect(mockRouteur.push).toHaveBeenCalledWith({ pathname: '/pharmacie/[id]/itineraire', params: { id: 'ph_0142' } });
    await fireEvent.press(screen.getByRole('button', { name: /^La plus proche : Pharmacie de la Paix, De garde, ouverte toute la nuit, environ 0,7 km, environ \d+ min à pied/ }));
    expect(mockRouteur.push).toHaveBeenCalledWith({ pathname: '/pharmacie/[id]', params: { id: 'ph_0142' } });
    ouvrirLien.mockRestore();
  });

  it('filtre « Toute la nuit » : la nouvelle liste tout de suite, sans attente, et remonte en haut', async () => {
    const remonter = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => undefined);
    const annonce = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
    await rendre(<ListeGardes />);
    await screen.findByText('Pharmacie des Nations');
    await fireEvent.press(screen.getByTestId('filtre-garde-nuit'));
    // Filtres collés en haut : la liste remonte là où s'affiche la plus proche du nouveau choix.
    expect(remonter).toHaveBeenCalledWith({ offset: 0, animated: true });
    // Tri fait sur le téléphone : aucune croix, la carte et les lignes sont là au même rendu.
    expect(screen.queryByTestId('chargement-filtre')).toBeNull();
    expect(screen.getByTestId('bloc-garde-plus-proche')).toBeTruthy();
    expect(screen.getByText('Pharmacie des Oliviers')).toBeTruthy();
    expect(screen.queryByText('Pharmacie des Nations')).toBeNull();
    // Le lecteur d'écran entend le résultat : nombre, plus proche et distance.
    expect(annonce).toHaveBeenCalledWith(expect.stringMatching(/^\d+ pharmacies? de garde\. La plus proche\s: Pharmacie de la Paix, environ 0,7 km\.$/), { queue: true });
    remonter.mockRestore();
    annonce.mockRestore();
  });

  it('commune en pastille : toute la pilule ouvre le choix de zone, « Changer » reste lu', async () => {
    await rendre(<ListeGardes />);
    await screen.findByText('6 pharmacies ouvertes cette nuit');
    const pastille = screen.getByTestId('pastille-zone-garde');
    expect(pastille.props.accessibilityLabel).toMatch(/\. Changer$/);
    expect(screen.queryByText('Changer')).toBeNull();
    await fireEvent.press(pastille);
    expect(mockRouteur.push).toHaveBeenCalledWith('/zone');
  });

  it('« Partager » (bouton rond du bandeau) envoie la liste affichée : titre, période et une ligne par pharmacie', async () => {
    const partage = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
    await rendre(<ListeGardes />);
    await screen.findByText('Pharmacie des Nations');
    await fireEvent.press(screen.getByTestId('filtre-garde-nuit'));
    await fireEvent.press(screen.getByRole('button', { name: 'Partager la liste des pharmacies de garde' }));
    const message = (partage.mock.calls[0]?.[0] as { message: string }).message;
    expect(message).toMatch(/^Pharmacies de garde · /);
    expect(message).toMatch(/\nTour de garde du sam\. \d+( \p{L}+\.)? au sam\. \d+ \p{L}+\.\n/u);
    expect(message).toMatch(/• Pharmacie de la Paix \(Cocody\) : \+225 01 23 45 67 89/);
    // Le filtre « Toute la nuit » s'applique aussi au partage.
    expect(message).not.toMatch(/Pharmacie des Nations/);
    partage.mockRestore();
  });

  it('glisser pour actualiser : roue verte sur la liste', async () => {
    await rendre(<ListeGardes />);
    expect(await screen.findByText('6 pharmacies ouvertes cette nuit')).toBeTruthy();
    const controle = screen.getByTestId('liste-gardes').props.refreshControl;
    expect(controle.props.tintColor).toBe(jetonsJour.vert);
    expect(controle.props.refreshing).toBe(false);
  });

  it('nuit : même mise en page que le jour, bandeau plus sombre', async () => {
    await rendre(<ListeGardes />, { theme: 'nuit' });
    expect(await screen.findByTestId('garde-periode')).toHaveTextContent(/liste confirmée le /);
    expect(screen.getByTestId('bandeau-garde')).toHaveStyle({ backgroundColor: jetonsNuit.bandeauGarde });
    expect(screen.getByText('La plus proche')).toBeTruthy();
    expect(screen.getByTestId('pastille-zone-garde')).toBeTruthy();
    expect(screen.getByTestId('bouton-partager-gardes')).toBeTruthy();
    expect(screen.getByTestId('conseil-garde')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Pharmacie des Oliviers, Ouverte toute la nuit/ }));
    expect(mockRouteur.push).toHaveBeenCalledWith({ pathname: '/pharmacie/[id]', params: { id: 'ph_0163' } });
  });
});

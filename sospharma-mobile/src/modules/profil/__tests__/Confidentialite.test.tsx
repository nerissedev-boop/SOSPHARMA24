import { fireEvent, screen } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Linking } from 'react-native';

import en from '@/commun/lib/i18n/en.json';
import fr from '@/commun/lib/i18n/fr.json';
import { rendre } from '@/commun/lib/tests/rendu';

import Confidentialite, { CONTACT_DONNEES, PAGE_WEB_CONFIDENTIALITE } from '../ecrans/Confidentialite';

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
}));

describe('Écran Confidentialité', () => {
  beforeEach(() => jest.restoreAllMocks());

  it('dit l’essentiel d’abord, puis chaque section, l’éditeur et la date', async () => {
    await rendre(<Confidentialite />);
    expect(screen.getByText(fr.confidentialite.intro)).toBeTruthy();
    for (const section of Object.values(fr.confidentialite.sections)) expect(screen.getByText(section.titre)).toBeTruthy();
    expect(screen.getByText(/édité par MBALI-SAH Aube Nérisse, ingénieur logiciel, à Koumassi/)).toBeTruthy();
    expect(screen.getByText(/effaçons 12 mois après leur envoi/)).toBeTruthy();
    expect(screen.getByText(/effaçons la photo d’origine et la position 12 mois après notre décision/)).toBeTruthy();
    expect(screen.getByText(fr.confidentialite.misAJour)).toBeTruthy();
  });

  it('l’adresse de contact ouvre un e-mail, le lien web ouvre la page publique', async () => {
    const ouvrir = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await rendre(<Confidentialite />);
    expect(screen.getByText(`Écrire à ${CONTACT_DONNEES}`)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('lien-contact-donnees'));
    expect(ouvrir).toHaveBeenLastCalledWith(expect.stringMatching(new RegExp(`^mailto:${CONTACT_DONNEES}`)));
    await fireEvent.press(screen.getByTestId('lien-page-web-confidentialite'));
    expect(ouvrir).toHaveBeenLastCalledWith(PAGE_WEB_CONFIDENTIALITE);
  });

  it('les deux langues ont les mêmes sections et les mêmes paragraphes', () => {
    expect(Object.keys(en.confidentialite.sections)).toEqual(Object.keys(fr.confidentialite.sections));
    for (const [cle, section] of Object.entries(fr.confidentialite.sections)) {
      const anglais = en.confidentialite.sections[cle as keyof typeof en.confidentialite.sections];
      expect(anglais.texte.split('\n\n')).toHaveLength(section.texte.split('\n\n').length);
    }
  });

  it('la page web publique reprend le texte français (sinon : npm run confidentialite:page)', () => {
    const page = readFileSync(resolve(__dirname, '../../../../../sospharma-admin/public/confidentialite.html'), 'utf8');
    const textes = [fr.confidentialite.intro, fr.confidentialite.misAJour, CONTACT_DONNEES];
    for (const section of Object.values(fr.confidentialite.sections)) textes.push(section.titre, ...section.texte.split('\n\n'));
    for (const texte of textes) expect(page).toContain(texte);
  });
});

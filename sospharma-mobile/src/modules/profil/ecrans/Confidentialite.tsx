import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ecrireEmail, t } from '@/commun/lib';
import { CIBLE_TACTILE, espacements, useTheme } from '@/commun/theme';
import { avecErrorBoundary, Ecran, EnTete, Texte, useRetour } from '@/commun/ui';

/** Adresse des demandes sur les données (choisie par l'éditeur le 19 déc. 2026). */
export const CONTACT_DONNEES = 'aubembali@gmail.com';
/** Même texte, en français, pour la fiche Play Store (sospharma-admin/public/confidentialite.html). */
export const PAGE_WEB_CONFIDENTIALITE = 'https://app.oculismanager.com/confidentialite.html';

/** Ordre de lecture : qui, la position, ce qui est lié au téléphone, ce qu'on envoie, les tiers, les agents, les droits. */
const SECTIONS = ['responsable', 'position', 'appareil', 'envois', 'services', 'agents', 'droits'] as const;

/**
 * Confidentialité (Profil → Aide). Texte seul, lisible hors connexion : rien à accepter, rien au démarrage.
 * Tout changement de ce que l'app collecte doit se retrouver ici, dans en.json et sur la page web.
 */
function Confidentialite() {
  const retour = useRetour();
  const { couleurs: c } = useTheme();

  return (
    <Ecran testID="ecran-confidentialite">
      <ScrollView contentContainerStyle={styles.contenu}>
        <EnTete titre={t('confidentialite.titre')} onRetour={retour} />
        <Texte variante="corpsFort">{t('confidentialite.intro')}</Texte>

        {SECTIONS.map((cle) => (
          <View key={cle} style={styles.section}>
            <Texte variante="section" accessibilityRole="header">
              {t(`confidentialite.sections.${cle}.titre`)}
            </Texte>
            {t(`confidentialite.sections.${cle}.texte`)
              .split('\n\n')
              .map((paragraphe) => (
                <Texte key={paragraphe} variante="corps" couleur={c.texteSecondaire}>
                  {paragraphe}
                </Texte>
              ))}
            {cle === 'responsable' ? (
              <Pressable
                onPress={() => void ecrireEmail(CONTACT_DONNEES, t('confidentialite.titre'))}
                accessibilityRole="link"
                style={({ pressed }) => [styles.lien, { opacity: pressed ? 0.7 : 1 }]}
                testID="lien-contact-donnees"
              >
                <Texte variante="corpsFort" couleur={c.vert}>
                  {t('confidentialite.ecrire', { adresse: CONTACT_DONNEES })}
                </Texte>
              </Pressable>
            ) : null}
          </View>
        ))}

        <View style={styles.pied}>
          <Pressable
            onPress={() => void Linking.openURL(PAGE_WEB_CONFIDENTIALITE)}
            accessibilityRole="link"
            style={({ pressed }) => [styles.lien, { opacity: pressed ? 0.7 : 1 }]}
            testID="lien-page-web-confidentialite"
          >
            <Texte variante="corpsFort" couleur={c.vert}>
              {t('confidentialite.pageWeb')}
            </Texte>
          </Pressable>
          <Texte variante="petit" couleur={c.texteTertiaire}>
            {t('confidentialite.misAJour')}
          </Texte>
        </View>
      </ScrollView>
    </Ecran>
  );
}

const styles = StyleSheet.create({
  contenu: { paddingTop: 16, paddingHorizontal: espacements.gouttiere, paddingBottom: 32, gap: 16 },
  section: { gap: 8, paddingTop: 8 },
  lien: { minHeight: CIBLE_TACTILE, justifyContent: 'center' },
  pied: { paddingTop: 8, gap: 4 },
});

export default avecErrorBoundary(Confidentialite, 'Confidentialite');

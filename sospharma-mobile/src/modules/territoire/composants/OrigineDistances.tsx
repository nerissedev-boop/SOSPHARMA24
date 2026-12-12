import { Pressable, StyleSheet, View } from 'react-native';

import { de, t, useSession } from '@/commun/lib';
import { CIBLE_TACTILE, useTheme } from '@/commun/theme';
import { Texte } from '@/commun/ui';

import { useAutorisationPosition, useMeLocaliser } from '../hooks/usePosition';
import { useZoneCourante } from '../hooks/useZone';

/** Lien sur une ligne de texte : 24 de haut à l'œil, 48 sous le doigt. */
const HAUTEUR_LIEN = CIBLE_TACTILE / 2;
const DEBORD = (CIBLE_TACTILE - HAUTEUR_LIEN) / 2;

/**
 * Sous la zone du bandeau de l'Accueil (fond foncé) : dit d'où partent les distances quand ce n'est
 * pas de la position de l'usager (autorisation refusée ou pas encore demandée, commune choisie à la
 * main), avec « Me localiser ». Une ligne, pas de fenêtre : rien ne retarde « Appeler ».
 * Rien quand la position est connue et utilisée.
 */
export function OrigineDistances({ testID = 'origine-distances' }: { testID?: string }) {
  const { couleurs: c } = useTheme();
  const { zone } = useZoneCourante();
  const position = useSession((e) => e.position);
  const { autorisation } = useAutorisationPosition();
  const { localiser, enCours } = useMeLocaliser();

  const depuisCentre = zone !== null && (zone.source === 'manuelle' || (position === null && autorisation !== null && autorisation.permission !== 'accordee'));
  if (!depuisCentre) return null;

  return (
    <View style={styles.ligne} testID={testID}>
      <Texte variante="petit" couleur={c.vertTendre} style={styles.texte}>
        {t('zone.origineCentre', { deCommune: de(zone.nom), commune: zone.nom })}
      </Texte>
      <Pressable
        onPress={localiser}
        disabled={enCours}
        accessibilityRole="button"
        accessibilityState={{ busy: enCours, disabled: enCours }}
        hitSlop={{ top: DEBORD, bottom: DEBORD }}
        style={({ pressed }) => [styles.lien, { opacity: pressed || enCours ? 0.7 : 1 }]}
        testID={`${testID}-localiser`}
      >
        <Texte variante="petitFort" couleur={c.blanc} style={styles.souligne}>
          {t('zone.meLocaliser')}
        </Texte>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  ligne: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 10 },
  texte: { flexShrink: 1 },
  lien: { minHeight: HAUTEUR_LIEN, justifyContent: 'center' },
  souligne: { textDecorationLine: 'underline' },
});

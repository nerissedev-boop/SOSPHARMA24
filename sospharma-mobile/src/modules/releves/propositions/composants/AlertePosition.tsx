import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ouvrirReglages, t } from '@/commun/lib';
import { useTheme } from '@/commun/theme';
import { Bouton, Texte } from '@/commun/ui';
import type { EtatPosition } from '@/modules/releves/hooks/usePositionPrecise';

type Props = { etat: EtatPosition; onRelancer: () => void; style?: StyleProp<ViewStyle> };

/** Position refusée ou introuvable : sans elle, rien ne peut partir. */
export function AlertePosition({ etat, onRelancer, style }: Props) {
  const { couleurs: c } = useTheme();
  if (etat.statut !== 'refusee' && etat.statut !== 'erreur') return null;
  const refusee = etat.statut === 'refusee';
  return (
    <View style={[style, styles.alerte]}>
      <Texte variante="petitFort" couleur={c.rougeTexte}>
        {t(refusee ? 'proposer.positionRefusee' : 'releve.positionErreur')}
      </Texte>
      <Bouton
        libelle={t(refusee ? 'proposer.ouvrirReglages' : 'releve.reessayer')}
        icone={refusee ? 'localisation' : 'actualiser'}
        variante="secondaire"
        onPress={() => (refusee ? void ouvrirReglages() : onRelancer())}
      />
    </View>
  );
}

const styles = StyleSheet.create({ alerte: { gap: 10 } });

import { Text, type TextProps, type TextStyle } from 'react-native';

import { useTheme } from '../theme/Theme';
import type { Variante } from '../theme/typographie';

/** Texte agrandi par le téléphone : le contenu suit jusqu'à 200 % (titres, noms, phrases, champs). */
export const AGRANDISSEMENT_MAX = 2;
/** Pilules, onglets et badges : leur hauteur et leur largeur sont comptées, ils s'arrêtent à 130 %. */
export const AGRANDISSEMENT_COMPACT = 1.3;

export type PropsTexte = TextProps & {
  variante?: Variante;
  couleur?: string;
  aligne?: TextStyle['textAlign'];
  /** Titre d'écran ou de section : annoncé comme en-tête par les lecteurs d'écran. */
  titre?: boolean;
  /** Libellé d'une pilule, d'un onglet ou d'un badge : agrandi jusqu'à 130 % seulement. */
  compact?: boolean;
};

export function Texte({ variante = 'texte', couleur, aligne, titre, compact, style, ...props }: PropsTexte) {
  const theme = useTheme();
  return (
    <Text
      accessibilityRole={titre ? 'header' : props.accessibilityRole}
      maxFontSizeMultiplier={compact ? AGRANDISSEMENT_COMPACT : AGRANDISSEMENT_MAX}
      style={[theme.typo[variante], { color: couleur ?? theme.couleurs.texte, textAlign: aligne }, style]}
      {...props}
    />
  );
}

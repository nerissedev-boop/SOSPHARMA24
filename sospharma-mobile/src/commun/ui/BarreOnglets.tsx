import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '../lib/i18n';
import { useSessionAgent } from '../lib/sessionAgent';
import { rayons } from '../theme/rayons';
import { useTheme } from '../theme/Theme';
import {
  HiAmbulance24px,
  HiGeoLocation,
  HiGeoLocationOutline,
  HiHome,
  HiHomeOutline,
  HiUiUserProfile,
  HiUiUserProfileOutline,
} from './icones/healthicons';
import { IconeLune, IconeReleves } from './icones/trait';
import { useReserveBas } from './reserveBas';
import { Texte } from './Texte';

/**
 * Rond rouge de l'onglet Urgence : l'ambulance y fait 26, comme les autres icônes. Il remonte de 8 dans
 * la marge haute de la barre : son libellé reste sur la ligne des autres (4 + 26 + 4 = -8 + 40 + 2) et
 * la barre garde sa hauteur.
 */
const ROND_URGENCE = 40;
const REMONTEE_URGENCE = 8;

export type CleOnglet = 'accueil' | 'carte' | 'urgence' | 'garde' | 'profil' | 'releves';
export const ORDRE_ONGLETS: CleOnglet[] = ['accueil', 'carte', 'urgence', 'garde', 'profil'];
/** Agent terrain connecté : l'onglet « Relevés » (presse-papiers) remplace l'onglet Profil. */
export const ORDRE_ONGLETS_AGENT: CleOnglet[] = ['accueil', 'carte', 'urgence', 'garde', 'releves'];

type Props = {
  actif: CleOnglet | null;
  onSelection: (cle: CleOnglet) => void;
};

/**
 * Barre d'onglets personnalisée (5 onglets) : Urgence = cercle rouge avec l'ambulance,
 * Garde actif en rouge, sinon actif vert. Fond blanc, haut arrondi de 20, à plat (refonte v2), sans bordure.
 * Utilisable par le navigateur d'onglets ou seule (écrans hors onglets des maquettes).
 */
export function BarreOnglets({ actif, onSelection }: Props) {
  const { couleurs: c } = useTheme();
  const insets = useSafeAreaInsets();
  const agentConnecte = useSessionAgent((e) => e.agent !== null);
  const reserve = useReserveBas();

  const rendu = (cle: CleOnglet) => {
    const estActif = actif === cle;
    const couleurActive = cle === 'garde' ? c.ongletGardeActif : cle === 'urgence' ? c.ongletUrgenceActif : c.ongletActif;
    const teinte = estActif ? couleurActive : c.ongletInactif;
    let icone;
    switch (cle) {
      // Contour au repos, plein quand l'onglet est actif : la forme dit l'onglet courant, pas seulement la couleur.
      case 'accueil':
        icone = estActif ? <HiHome size={26} color={teinte} /> : <HiHomeOutline size={26} color={teinte} />;
        break;
      case 'carte':
        icone = estActif ? <HiGeoLocation size={26} color={teinte} /> : <HiGeoLocationOutline size={26} color={teinte} />;
        break;
      case 'urgence':
        // L'ambulance, comme le SAMU sur l'écran Urgence : un « + » se lirait « ajouter ».
        icone = (
          <View style={[styles.urgence, { backgroundColor: c.rougeVif }]} testID="onglet-urgence-rond">
            {/* Variante 24 px : ses traits épais restent lisibles à cette taille, ceux de la 48 px s'amincissent. */}
            <HiAmbulance24px size={26} color={c.blanc} />
          </View>
        );
        break;
      case 'garde':
        icone = <IconeLune size={22} color={teinte} plein={estActif} />;
        break;
      case 'profil':
        icone = estActif ? <HiUiUserProfile size={26} color={teinte} /> : <HiUiUserProfileOutline size={26} color={teinte} />;
        break;
      case 'releves':
        icone = <IconeReleves size={22} color={teinte} />;
        break;
    }
    return (
      <Pressable
        key={cle}
        testID={`onglet-${cle}`}
        onPress={() => onSelection(cle)}
        accessibilityRole="tab"
        accessibilityLabel={t(`onglets.${cle}`)}
        accessibilityState={{ selected: estActif }}
        style={[styles.onglet, { paddingTop: cle === 'urgence' ? 0 : cle === 'garde' || cle === 'releves' ? 6 : 4, gap: cle === 'urgence' ? 2 : 4 }]}
      >
        {icone}
        <Texte variante={estActif ? 'miniFort' : 'mini'} couleur={teinte} style={estActif ? styles.libelleActif : undefined} compact>
          {t(`onglets.${cle}`)}
        </Texte>
      </Pressable>
    );
  };

  return (
    <View
      ref={reserve}
      accessibilityRole="tablist"
      accessibilityLabel={t('onglets.navigation')}
      style={[
        styles.barre,
        { backgroundColor: c.navigation, paddingBottom: Math.max(insets.bottom, 12), minHeight: 66 + Math.max(insets.bottom, 12) },
      ]}
    >
      {(agentConnecte ? ORDRE_ONGLETS_AGENT : ORDRE_ONGLETS).map(rendu)}
    </View>
  );
}

const styles = StyleSheet.create({
  barre: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-start',
    paddingTop: 8,
    paddingHorizontal: 4,
    borderTopLeftRadius: rayons.surface,
    borderTopRightRadius: rayons.surface,
  },
  onglet: { minWidth: 60, minHeight: 50, alignItems: 'center' },
  urgence: {
    width: ROND_URGENCE,
    height: ROND_URGENCE,
    borderRadius: ROND_URGENCE / 2,
    marginTop: -REMONTEE_URGENCE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  libelleActif: { fontFamily: 'PlusJakartaSans_700Bold' },
});

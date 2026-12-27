import { ActivityIndicator, Image, Pressable, StyleSheet, View } from 'react-native';

import { t, useAnnonce } from '@/commun/lib';
import { rayons, useTheme } from '@/commun/theme';
import { Bouton, IconeAppareilPhoto, IconeCoche, IconeLieu, Texte } from '@/commun/ui';

import type { FacadeSurPlace } from '../useFacadeSurPlace';

type Props = {
  facade: FacadeSurPlace | null;
  photoEnCours: boolean;
  onPhotographier: () => void;
  erreur?: string;
};

/** Photo de la façade (obligatoire) et état de la position prise avec elle. */
export function PhotoFacade({ facade, photoEnCours, onPhotographier, erreur }: Props) {
  const { couleurs: c } = useTheme();
  const position = facade?.position;
  const etatPosition = !facade
    ? null
    : position
      ? t('proposer.photoPositionOk', { precision: position.precision })
      : t(facade.sansPosition ? 'proposer.photoSansPosition' : 'proposer.photoPositionRecherche');
  useAnnonce(etatPosition, { horsEcran: true });
  useAnnonce(erreur, { horsEcran: true });

  return (
    <View style={styles.bloc}>
      <View style={styles.photo}>
        <Pressable
          onPress={onPhotographier}
          accessibilityRole="button"
          accessibilityLabel={facade ? t('proposer.reprendre') : t('proposer.prendre')}
          style={[styles.vignette, { backgroundColor: c.photoFond }]}
          testID="bouton-photo-facade"
        >
          {facade ? <Image source={{ uri: facade.photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
          {photoEnCours ? (
            <ActivityIndicator color={c.photoTexte} />
          ) : facade ? (
            <View style={[styles.badge, { backgroundColor: c.vert }]}>
              <IconeCoche size={12} color={c.blanc} strokeWidth={3} />
              <Texte variante="mini" couleur={c.blanc}>
                {t('proposer.facade')}
              </Texte>
            </View>
          ) : (
            <IconeAppareilPhoto size={32} color={c.photoTexte} />
          )}
        </Pressable>
        <View style={styles.texteVignette}>
          <Texte variante="nomPetit">{t('proposer.photoTitre')}</Texte>
          <Texte variante="libelle" couleur={c.texteSecondaire} style={styles.interligneCourt}>
            {t('proposer.photoTexte')}
          </Texte>
          <Bouton
            libelle={facade ? t('proposer.reprendre') : t('proposer.prendre')}
            icone="photo"
            variante="clair"
            hauteur={44}
            tailleIcone={16}
            typo="libelleFort"
            onPress={onPhotographier}
            style={styles.boutonPhoto}
            testID="bouton-prendre-facade"
          />
        </View>
      </View>
      {etatPosition ? (
        <View style={styles.etat} testID="position-photo">
          {position ? (
            <IconeCoche size={16} color={c.vert} strokeWidth={3} />
          ) : facade?.sansPosition ? (
            <IconeLieu size={16} color={c.ocreTexte} />
          ) : (
            <ActivityIndicator size="small" color={c.vert} />
          )}
          <Texte variante="petitFort" couleur={position ? c.vertTexte : facade?.sansPosition ? c.ocreTexte : c.texteSecondaire} style={styles.flex}>
            {etatPosition}
          </Texte>
        </View>
      ) : null}
      {erreur ? (
        <Texte variante="petitFort" couleur={c.rougeTexte} testID="erreur-photo">
          {erreur}
        </Texte>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bloc: { gap: 10 },
  photo: { flexDirection: 'row', gap: 12, alignItems: 'stretch' },
  vignette: { width: 118, height: 96, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: rayons.touche },
  badge: { position: 'absolute', left: 6, top: 6, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 3 },
  texteVignette: { flex: 1, justifyContent: 'center', gap: 4 },
  interligneCourt: { lineHeight: 17 },
  boutonPhoto: { alignSelf: 'flex-start', paddingHorizontal: 10, marginTop: 2 },
  etat: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});

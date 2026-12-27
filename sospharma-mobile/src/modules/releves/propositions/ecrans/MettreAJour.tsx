import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { reactionPour, type PlageHoraire } from '@/commun/api';
import { alerte, communeEtVille, t } from '@/commun/lib';
import { rayons, useTheme } from '@/commun/theme';
import {
  avecErrorBoundary,
  Bouton,
  ChampSaisie,
  ChargementCroix,
  Ecran,
  EnTete,
  EtatVide,
  IconeBouclier,
  IconeChevronDroite,
  IconeHorloge,
  PastilleStatut,
  PiedFixe,
  Texte,
  useRetour,
} from '@/commun/ui';
import { usePharmacie } from '@/modules/pharmacies';

import { EditeurHoraires } from '@/modules/releves/composants/EditeurHoraires';
import { usePositionPrecise } from '@/modules/releves/hooks/usePositionPrecise';
import { horairesModifies, resumeHoraires } from '@/modules/releves/horaires';
import { AlertePosition } from '../composants/AlertePosition';
import { PhotoFacade } from '../composants/PhotoFacade';
import { champsPriseDeVue, useFacadeSurPlace } from '../useFacadeSurPlace';
import { useEnvoyerProposition } from '../usePropositions';

/**
 * Mise à jour d'une fiche par un usager : façade prise sur place, puis adresse et horaires s'ils ont
 * changé. Un champ laissé tel quel ne part pas. Les agents gardent leur relevé (`/releve/position`).
 */
function MettreAJour() {
  const router = useRouter();
  const retour = useRetour();
  const { couleurs: c } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { fiche, error } = usePharmacie(id ?? '');
  const { etat, relancer } = usePositionPrecise();
  const { facade, photoEnCours, photographier } = useFacadeSurPlace(etat);
  // null tant que l'usager n'a rien changé.
  const [adresse, setAdresse] = useState<string | null>(null);
  const [horaires, setHoraires] = useState<PlageHoraire[] | null>(null);
  const [horairesOuverts, setHorairesOuverts] = useState(false);
  const envoi = useEnvoyerProposition();

  if (!fiche) {
    const reaction = error ? reactionPour(error) : null;
    return (
      <Ecran testID="ecran-mettre-a-jour">
        <View style={styles.contenu}>
          <EnTete titre={t('proposer.miseAJour.titre')} onRetour={retour} />
          {reaction ? (
            <EtatVide titre={'message' in reaction ? reaction.message : t('erreurs.introuvable')} />
          ) : (
            <ChargementCroix style={styles.chargement} />
          )}
        </View>
      </Ecran>
    );
  }

  const position = facade?.position ?? null;
  const adresseSaisie = adresse?.trim();
  const { adresse: erreurAdresse, ...autresErreurs } = envoi.erreurs;
  const erreurHoraires = Object.entries(autresErreurs).find(([champ]) => champ.startsWith('horaires'))?.[1];
  // Tout le reste (photo trop loin de la fiche, position imprécise) se corrige en reprenant la photo.
  const erreurPhoto = Object.entries(autresErreurs).find(([champ]) => !champ.startsWith('horaires'))?.[1];

  const reprendrePhoto = () => {
    envoi.effacerErreurs();
    void photographier();
  };

  const validerHoraires = (saisis: PlageHoraire[]) => {
    const modifies = horairesModifies(fiche.horaires, saisis);
    if (modifies?.length === 0) return alerte(t('proposer.miseAJour.horaires'), t('proposer.miseAJour.horairesVides'));
    setHoraires(modifies);
    setHorairesOuverts(false);
  };

  const envoyer = () => {
    if (!facade || !position) return;
    envoi.mutate(
      {
        corps: {
          ...champsPriseDeVue(facade, position),
          latitude: position.latitude,
          longitude: position.longitude,
          pharmacie: fiche.id,
          ...(adresseSaisie && adresseSaisie !== fiche.adresse ? { adresse: adresseSaisie } : {}),
          ...(horaires ? { horaires } : {}),
        },
        facade: facade.photo,
      },
      { onSuccess: () => router.replace({ pathname: '/proposition/envoyee', params: { nom: fiche.nom, type: 'mise_a_jour' } }) },
    );
  };

  const horairesConnus = fiche.h24 || fiche.horaires.length > 0;
  const texteHoraires = horaires
    ? t('proposer.miseAJour.horairesProposes', { horaires: resumeHoraires(horaires) })
    : horairesConnus
      ? resumeHoraires(fiche.horaires, fiche.h24)
      : t('proposer.miseAJour.horairesInconnus');

  return (
    <Ecran testID="ecran-mettre-a-jour">
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView contentContainerStyle={styles.contenu} keyboardShouldPersistTaps="handled">
          <EnTete titre={t('proposer.miseAJour.titre')} onRetour={retour} />
          <View style={[styles.pharmacie, { backgroundColor: c.surface }]}>
            <PastilleStatut statut={fiche.statut} taille={38} tailleIcone={24} />
            <View style={styles.textes}>
              <Texte variante="nom">{fiche.nom}</Texte>
              <Texte variante="libelle" couleur={c.texteSecondaire}>
                {communeEtVille(fiche.commune, fiche.ville)}
              </Texte>
            </View>
          </View>
          <Texte variante="petit" couleur={c.texteSecondaire} style={styles.interligne}>
            {t('proposer.miseAJour.intro')}
          </Texte>

          <AlertePosition etat={etat} onRelancer={() => void relancer()} />
          <PhotoFacade facade={facade} photoEnCours={photoEnCours} onPhotographier={reprendrePhoto} erreur={erreurPhoto} />

          <ChampSaisie
            libelle={`${t('proposer.miseAJour.adresse')} ${t('proposer.facultatif')}`}
            varianteLibelle="petitFort"
            icone="lieu"
            hauteur={48}
            placeholder={t('releve.adressePlaceholder')}
            value={adresse ?? fiche.adresse}
            onChangeText={setAdresse}
            maxLength={255}
            erreur={erreurAdresse}
            testID="champ-adresse"
          />

          <View style={styles.bloc}>
            <Pressable
              onPress={() => setHorairesOuverts(true)}
              accessibilityRole="button"
              accessibilityLabel={`${t('proposer.miseAJour.horaires')} ${t('proposer.facultatif')}, ${texteHoraires}`}
              style={({ pressed }) => [styles.horaires, { backgroundColor: horaires ? c.vertClair : c.surface, opacity: pressed ? 0.8 : 1 }]}
              testID="ligne-horaires"
            >
              <IconeHorloge size={22} color={c.vert} />
              <View style={styles.textes}>
                <Texte variante="petitFort">{`${t('proposer.miseAJour.horaires')} ${t('proposer.facultatif')}`}</Texte>
                <Texte variante="petit" couleur={horaires ? c.vertTexte : c.texteSecondaire}>
                  {texteHoraires}
                </Texte>
              </View>
              <IconeChevronDroite size={16} color={c.texteTertiaire} />
            </Pressable>
            {erreurHoraires ? (
              <Texte variante="libelleMoyen" couleur={c.rougeTexte} accessibilityLiveRegion="polite">
                {erreurHoraires}
              </Texte>
            ) : null}
          </View>

          <View style={styles.note}>
            <IconeBouclier size={16} color={c.vert} />
            <Texte variante="libelle" couleur={c.texteSecondaire} style={styles.texteNote}>
              {t('proposer.miseAJour.note')}
            </Texte>
          </View>
        </ScrollView>
        <PiedFixe>
          <Bouton
            libelle={t('proposer.miseAJour.envoyer')}
            icone="envoyer"
            hauteur={54}
            typo="boutonGrand"
            desactive={!position}
            accessibilityHint={position ? undefined : t('proposer.manque', { elements: t(facade ? 'proposer.manquePosition' : 'proposer.manquePhoto') })}
            chargement={envoi.isPending}
            onPress={envoyer}
            testID="bouton-envoyer-mise-a-jour"
          />
          <Texte variante="libelle" couleur={envoi.echecReseau ? c.ocreTexte : c.texteSecondaire} aligne="center">
            {envoi.echecReseau ?? (facade && !position ? t('proposer.manque', { elements: t('proposer.manquePosition') }) : t('proposer.surPlace'))}
          </Texte>
        </PiedFixe>
      </KeyboardAvoidingView>
      <EditeurHoraires
        visible={horairesOuverts}
        horaires={horaires ?? fiche.horaires}
        onFermer={() => setHorairesOuverts(false)}
        onValider={validerHoraires}
      />
    </Ecran>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  contenu: { paddingTop: 16, paddingHorizontal: 20, paddingBottom: 24, gap: 14 },
  chargement: { marginTop: 60 },
  interligne: { lineHeight: 19 },
  pharmacie: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14, borderRadius: rayons.touche },
  textes: { flex: 1, gap: 2 },
  bloc: { gap: 6 },
  horaires: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 8, borderRadius: rayons.touche },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  texteNote: { flex: 1, lineHeight: 18 },
});

export default avecErrorBoundary(MettreAJour, 'MettreAJour');

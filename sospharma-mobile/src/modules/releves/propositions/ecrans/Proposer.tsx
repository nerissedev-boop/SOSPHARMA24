import { useRouter } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { communeEtVille, distanceMetres, t, type Coordonnees } from '@/commun/lib';
import { ombres, rayons, useTheme } from '@/commun/theme';
import {
  avecErrorBoundary,
  Bouton,
  ChampSaisie,
  Ecran,
  EnTete,
  IconeBouclier,
  IconeCoche,
  IconeHorloge,
  IconeLieu,
  PiedFixe,
  Texte,
  useRetour,
} from '@/commun/ui';
import { CarteBase, carteDisponible, PointPosition, Repere, type RefCarte } from '@/commun/ui/carte';
import { useZoneDetectee } from '@/modules/territoire';

import { PRECISION_MAX_M, usePositionPrecise } from '@/modules/releves/hooks/usePositionPrecise';
import { AlertePosition } from '../composants/AlertePosition';
import { FeuilleVerification } from '../composants/FeuilleVerification';
import { PhotoFacade } from '../composants/PhotoFacade';
import { champsPriseDeVue, useFacadeSurPlace } from '../useFacadeSurPlace';
import { useEnvoyerProposition, useVerificationAutour } from '../usePropositions';

const ZOOM = 18;
/** Écart admis par l'API entre le repère et la position de la photo. */
const ECART_REPERE_MAX_M = 100;
const HAUTEUR_CARTE = 150;
const HAUTEUR_CARTE_AJUSTEE = 340;

/** Repère vert de la porte (pin + rond blanc), pointe en bas, au centre de la carte. */
function RepereEntree({ taille }: { taille: number }) {
  const { couleurs: c } = useTheme();
  return (
    <Svg width={taille} height={taille * 1.2} viewBox="0 0 100 120">
      <Path d="M50 4C25.7 4 6 23.7 6 48c0 29 44 68 44 68s44-39 44-68C94 23.7 74.3 4 50 4z" fill={c.vert} />
      <Circle cx="50" cy="46" r="16" fill={c.blanc} />
    </Svg>
  );
}

/**
 * 28 Proposer une pharmacie (usager sans compte) : position sur place, façade et nom obligatoires.
 * Pas de téléphone : les numéros viennent des imports et des agents. Rien n'est publié avant la vérification de l'équipe. La position envoyée
 * est celle de la photo : le formulaire peut se finir ailleurs.
 */
function Proposer() {
  const router = useRouter();
  const fermer = useRetour();
  const { couleurs: c, estNuit } = useTheme();
  const { etat, relancer } = usePositionPrecise();
  const carte = useRef<RefCarte>(null);
  const [centre, setCentre] = useState<Coordonnees | null>(null);
  const [ajustement, setAjustement] = useState(false);
  const [repereAjuste, setRepereAjuste] = useState(false);
  const { facade, photoEnCours, photographier } = useFacadeSurPlace(etat);
  const [nom, setNom] = useState('');
  const envoi = useEnvoyerProposition();
  const verification = useVerificationAutour();
  const [feuilleOuverte, setFeuilleOuverte] = useState(false);

  // Avant la photo, la position du moment ; ensuite celle de la photo, qui ne bouge plus.
  const positionPhoto = facade?.position ?? null;
  const suivie = positionPhoto ?? (etat.statut === 'ok' ? etat : null);
  const gps = suivie ? { latitude: suivie.latitude, longitude: suivie.longitude } : null;
  const repere = carteDisponible ? (centre ?? gps) : gps;
  const precision = suivie?.precision ?? null;
  const precisionOk = precision !== null && precision <= PRECISION_MAX_M;
  const zone = useZoneDetectee(repere ? { latitude: Number(repere.latitude.toFixed(4)), longitude: Number(repere.longitude.toFixed(4)) } : null);

  // La carte s'est ouverte sur la première position reçue : à la photo, elle vient sur la sienne,
  // sauf si le repère a été placé à la main et reste acceptable.
  const suivrePhoto = useEffectEvent((p: Coordonnees) => {
    if (repereAjuste && centre && distanceMetres(centre, p) <= ECART_REPERE_MAX_M) return;
    carte.current?.recentrer(p, ZOOM);
  });
  useEffect(() => {
    if (positionPhoto) suivrePhoto(positionPhoto);
  }, [positionPhoto]);

  const manques = [
    !facade ? t('proposer.manquePhoto') : null,
    facade && !positionPhoto ? t('proposer.manquePosition') : null,
    nom.trim().length < 2 ? t('proposer.manqueNom') : null,
  ].filter((m): m is string => m !== null);

  const reprendrePhoto = () => {
    envoi.effacerErreurs();
    void photographier();
  };

  /** « Envoyer » : d'abord la feuille de vérification (récapitulatif et pharmacies déjà connues à 100 m). */
  const verifier = () => {
    if (manques.length > 0 || !repere) return;
    setAjustement(false);
    setFeuilleOuverte(true);
    verification.mutate(repere);
  };

  const envoyer = (doublonsEcartes: string[]) => {
    if (manques.length > 0 || !repere || !facade || !positionPhoto) return;
    const nomPropre = nom.trim();
    envoi.mutate(
      {
        corps: {
          ...champsPriseDeVue(facade, positionPhoto),
          latitude: repere.latitude,
          longitude: repere.longitude,
          nom: nomPropre,
          doublons_ecartes: doublonsEcartes,
        },
        facade: facade.photo,
      },
      {
        onSuccess: () => {
          setFeuilleOuverte(false);
          router.replace({ pathname: '/proposition/envoyee', params: { nom: nomPropre } });
        },
        // Erreur : la feuille se ferme pour montrer les champs en erreur (ou le message).
        onError: () => setFeuilleOuverte(false),
      },
    );
  };

  const cestCelleCi = (pharmacieId: string) => {
    setFeuilleOuverte(false);
    router.replace({ pathname: '/pharmacie/[id]', params: { id: pharmacieId } });
  };

  const lieu = [
    zone.data ? communeEtVille(zone.data.zone.nom, zone.data.ville.nom) : null,
    precision !== null ? t('releve.precisionCourte', { precision }) : null,
  ]
    .filter(Boolean)
    .join(', ');

  const deplacement = gps && repere ? distanceMetres(gps, repere) : 0;
  const erreurPosition = envoi.erreurs.latitude ?? envoi.erreurs.longitude ?? envoi.erreurs.precision_m;

  return (
    <Ecran testID="ecran-proposer">
      <KeyboardAvoidingView behavior="padding" style={styles.flex}>
        <ScrollView contentContainerStyle={styles.contenu} keyboardShouldPersistTaps="handled" scrollEnabled={!ajustement}>
          <View style={styles.marges}>
            <EnTete titre={t('proposer.titre')} icone="fermer" onRetour={fermer} varianteTitre="titre" />
            <Texte variante="petit" couleur={c.texteSecondaire} style={styles.interligne}>
              {t('proposer.intro')}
            </Texte>
          </View>

          <View style={[styles.carte, { height: ajustement ? HAUTEUR_CARTE_AJUSTEE : HAUTEUR_CARTE, backgroundColor: c.carteFond }]} testID="carte-proposition">
            {gps && carteDisponible ? (
              <CarteBase nuit={estNuit} centreInitial={gps} zoomInitial={ZOOM} refCarte={carte} onVueChange={(v) => setCentre(v.centre)}>
                <Repere id="gps" coordonnees={gps}>
                  <PointPosition taille={18} />
                </Repere>
              </CarteBase>
            ) : null}
            {gps ? (
              <View pointerEvents="none" style={styles.repere} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <RepereEntree taille={34} />
              </View>
            ) : null}

            <View
              style={[styles.pastille, { backgroundColor: c.feuille }, ombres.boutonRond]}
              accessibilityLiveRegion="polite"
              testID="precision-proposition"
            >
              {precision === null ? (
                <ActivityIndicator size="small" color={c.vert} />
              ) : precisionOk ? (
                <IconeCoche size={14} color={c.vert} strokeWidth={3} />
              ) : (
                <IconeHorloge size={14} color={c.rougeTexte} strokeWidth={2.4} />
              )}
              <Texte variante="libelleFort" couleur={precision === null ? c.texteSecondaire : precisionOk ? c.vertTexte : c.rougeTexte}>
                {precision === null
                  ? t('proposer.positionRecherche')
                  : precisionOk
                    ? t('proposer.positionOk', { precision })
                    : t('proposer.positionImprecise', { precision })}
              </Texte>
            </View>

            {gps && carteDisponible ? (
              <Pressable
                onPress={() => {
                  if (ajustement) setAjustement(false);
                  else {
                    setAjustement(true);
                    setRepereAjuste(true);
                    carte.current?.recentrer(repere ?? gps, ZOOM);
                  }
                }}
                accessibilityRole="button"
                accessibilityHint={ajustement ? undefined : t('proposer.ajusterAide')}
                style={[styles.ajuster, { backgroundColor: c.feuille }, ombres.boutonRond]}
                testID="bouton-ajuster"
              >
                {ajustement ? <IconeCoche size={16} color={c.texte} strokeWidth={2.4} /> : <IconeLieu size={16} color={c.texte} />}
                <Texte variante="libelleFort">{ajustement ? t('proposer.terminer') : t('proposer.ajuster')}</Texte>
              </Pressable>
            ) : null}
          </View>
          {ajustement ? (
            <Texte variante="libelle" couleur={c.texteSecondaire} style={styles.marges}>
              {t('proposer.ajusterAide')}
              {deplacement > 0 ? ` ${t('releve.repereDeplace')} ${t('releve.deplacement', { metres: deplacement })}.` : ''}
            </Texte>
          ) : null}
          <AlertePosition etat={etat} onRelancer={() => void relancer()} style={styles.marges} />
          {erreurPosition ? (
            <Texte variante="libelleMoyen" couleur={c.rougeTexte} style={styles.marges}>
              {erreurPosition}
            </Texte>
          ) : null}

          <View style={styles.marges}>
            <PhotoFacade facade={facade} photoEnCours={photoEnCours} onPhotographier={reprendrePhoto} erreur={envoi.erreurs.photo} />
          </View>

          <View style={[styles.marges, styles.champs]}>
            <ChampSaisie
              libelle={t('proposer.nom')}
              icone="pharmacie"
              hauteur={48}
              varianteLibelle="petitFort"
              placeholder={t('proposer.nomPlaceholder')}
              value={nom}
              onChangeText={setNom}
              autoCapitalize="words"
              maxLength={150}
              erreur={envoi.erreurs.nom}
              testID="champ-nom"
            />
            <View style={styles.note}>
              <IconeBouclier size={16} color={c.vert} />
              <Texte variante="libelle" couleur={c.texteSecondaire} style={styles.flexTexte}>
                {t('proposer.note')}
              </Texte>
            </View>
          </View>
        </ScrollView>
        <PiedFixe>
          <Bouton
            libelle={t('proposer.envoyer')}
            icone="envoyer"
            hauteur={54}
            typo="boutonGrand"
            desactive={manques.length > 0}
            accessibilityHint={manques.length > 0 ? t('proposer.manque', { elements: manques.join(', ') }) : undefined}
            chargement={envoi.isPending}
            onPress={verifier}
            testID="bouton-envoyer-proposition"
          />
          <Texte variante="libelle" couleur={envoi.echecReseau ? c.ocreTexte : c.texteSecondaire} aligne="center">
            {envoi.echecReseau ??
              (manques.length > 0 && (facade || nom.trim() !== '') ? t('proposer.manque', { elements: manques.join(', ') }) : t('proposer.surPlace'))}
          </Texte>
        </PiedFixe>
      </KeyboardAvoidingView>
      <FeuilleVerification
        visible={feuilleOuverte}
        facade={facade?.photo ?? null}
        nom={nom.trim()}
        lieu={lieu}
        verification={verification.isSuccess ? verification.data : verification.isError ? { proches: [], verifiee: false } : null}
        envoiEnCours={envoi.isPending}
        onModifier={() => setFeuilleOuverte(false)}
        onCestCelleCi={cestCelleCi}
        onEnvoyer={envoyer}
      />
    </Ecran>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexTexte: { flex: 1, lineHeight: 18 },
  contenu: { paddingTop: 16, paddingBottom: 24, gap: 14 },
  marges: { paddingHorizontal: 20, gap: 4 },
  interligne: { lineHeight: 19 },
  carte: { marginHorizontal: 20, overflow: 'hidden' },
  repere: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', paddingBottom: 40 },
  pastille: { position: 'absolute', left: 10, top: 10, minHeight: 30, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: rayons.rond },
  ajuster: { position: 'absolute', right: 10, bottom: 10, minHeight: 44, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: rayons.touche },
  champs: { gap: 12 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
});

export default avecErrorBoundary(Proposer, 'Proposer');

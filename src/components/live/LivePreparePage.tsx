import {
  ArrowLeft,
  Calendar,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronRight,
  Globe,
  ImagePlus,
  Lock,
  Mic,
  MicOff,
  Radio,
  ShieldAlert,
  User,
  Users,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../../context/BlouContext';
import {
  createStreamingProvider,
  LiveService,
  type MediaDeviceCheckResult,
} from '../../services/live';
import type { LiveCategory, LiveMode, LiveSession, LiveVisibility } from '../../types/blou';
import { OptionPickerPage } from '../OptionPickerPage';

const LIVE_CATEGORIES: LiveCategory[] = [
  'general',
  'technology',
  'entrepreneurship',
  'culture',
  'education',
  'entertainment',
  'business',
  'wellness',
  'gaming',
  'news',
];

interface LivePreparePageProps {
  onBack: () => void;
  onSessionReady: (session: LiveSession) => void;
}

export function LivePreparePage({ onBack, onSessionReady }: LivePreparePageProps) {
  const { t } = useBlou();
  const provider = useMemo(() => createStreamingProvider(), []);

  const [subPage, setSubPage] = useState<'form' | 'category' | 'visibility' | 'mode'>('form');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<LiveCategory>('general');
  const [visibility, setVisibility] = useState<LiveVisibility>('public');
  const [mode, setMode] = useState<LiveMode>('solo');
  const [micEnabled, setMicEnabled] = useState(true);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');

  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);

  const [deviceCheck, setDeviceCheck] = useState<MediaDeviceCheckResult | null>(null);
  const [checkingDevices, setCheckingDevices] = useState(false);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  useEffect(() => {
    return () => {
      provider.releasePreviewStream(activeStreamRef.current);
      activeStreamRef.current = null;
    };
  }, [provider]);

  useEffect(() => {
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = deviceCheck?.previewStream || null;
    }
  }, [deviceCheck, subPage]);

  const handleCheckDevices = async () => {
    setCheckingDevices(true);
    setError(null);
    provider.releasePreviewStream(activeStreamRef.current);
    activeStreamRef.current = null;
    try {
      const result = await provider.checkLocalMediaDevices({
        audio: micEnabled,
        video: cameraEnabled,
      });
      activeStreamRef.current = result.previewStream;
      setDeviceCheck(result);
    } finally {
      setCheckingDevices(false);
    }
  };

  const handleSubmit = async (startImmediately: boolean) => {
    setError(null);
    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) {
      setError('Le titre du LIVE doit contenir au moins 3 caractères.');
      return;
    }
    if (isScheduled && !startImmediately && !scheduledFor) {
      setError('Veuillez choisir une date et une heure pour planifier votre LIVE.');
      return;
    }

    setSubmitting(true);
    try {
      const session = await LiveService.createSession({
        title: cleanTitle,
        description: description.trim(),
        category,
        visibility,
        mode,
        coverFile,
        micEnabled,
        cameraEnabled,
        scheduledFor: isScheduled && scheduledFor ? new Date(scheduledFor).toISOString() : null,
        startImmediately,
      });
      provider.releasePreviewStream(activeStreamRef.current);
      activeStreamRef.current = null;
      onSessionReady(session);
    } catch (err: any) {
      setError(err?.message || 'Impossible de préparer le LIVE.');
    } finally {
      setSubmitting(false);
    }
  };

  // Dedicated sub-pages for every selection
  if (subPage === 'category') {
    return (
      <OptionPickerPage<LiveCategory>
        title={t.live.fieldCategory}
        subtitle="Sélectionnez la thématique principale de votre direct"
        searchable
        searchPlaceholder="Rechercher une catégorie..."
        selectedValue={category}
        options={LIVE_CATEGORIES.map((cat) => ({
          value: cat,
          label: t.live.categories[cat],
        }))}
        onSelect={(val) => {
          setCategory(val);
          setSubPage('form');
        }}
        onBack={() => setSubPage('form')}
      />
    );
  }

  if (subPage === 'visibility') {
    return (
      <OptionPickerPage<LiveVisibility>
        title={t.live.fieldVisibility}
        subtitle="Définissez qui peut découvrir et rejoindre ce LIVE"
        selectedValue={visibility}
        options={[
          {
            value: 'public',
            label: t.live.visibilityPublic,
            description: t.live.visibilityPublicDesc,
            icon: Globe,
          },
          {
            value: 'private',
            label: t.live.visibilityPrivate,
            description: t.live.visibilityPrivateDesc,
            icon: Lock,
          },
        ]}
        onSelect={(val) => {
          setVisibility(val);
          setSubPage('form');
        }}
        onBack={() => setSubPage('form')}
      />
    );
  }

  if (subPage === 'mode') {
    return (
      <OptionPickerPage<LiveMode>
        title={t.live.fieldMode}
        subtitle="Choisissez comment vous souhaitez animer ce LIVE"
        selectedValue={mode}
        options={[
          {
            value: 'solo',
            label: t.live.modeSolo,
            description: t.live.modeSoloDesc,
            icon: User,
          },
          {
            value: 'guests',
            label: t.live.modeGuests,
            description: t.live.modeGuestsDesc,
            icon: Users,
          },
        ]}
        onSelect={(val) => {
          setMode(val);
          setSubPage('form');
        }}
        onBack={() => setSubPage('form')}
      />
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#080808]">
      {/* Sticky Top Header */}
      <div className="shrink-0 border-b border-[#EAEAEA] dark:border-[#242424] px-4 md:px-8 py-3 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            provider.releasePreviewStream(activeStreamRef.current);
            activeStreamRef.current = null;
            onBack();
          }}
          className="min-h-[44px] inline-flex items-center gap-2 text-xs font-semibold text-[#080808] dark:text-white hover:opacity-75"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t.live.title}</span>
        </button>

        <h1 className="text-sm font-semibold truncate">{t.live.prepareTitle}</h1>
        <div className="w-12" />
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-8 py-6">
        <div className="max-w-4xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 pb-8">
          {/* Left Column: Device & Permissions Preview */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#101010] overflow-hidden">
              <div className="aspect-video w-full bg-[#080808] text-white relative flex items-center justify-center overflow-hidden">
                {deviceCheck?.previewStream && cameraEnabled ? (
                  <video
                    ref={previewVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                ) : (
                  <div className="p-6 text-center space-y-2">
                    {cameraEnabled ? (
                      <Camera className="w-8 h-8 mx-auto text-[#8A8A8A]" />
                    ) : (
                      <CameraOff className="w-8 h-8 mx-auto text-[#8A8A8A]" />
                    )}
                    <p className="text-xs text-[#D4D4D4] font-medium">
                      {cameraEnabled
                        ? 'Aperçu local prêt pour vérification matérielle'
                        : 'Caméra désactivée pour cette préparation'}
                    </p>
                  </div>
                )}

                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMicEnabled((v) => !v)}
                      className={`min-h-[40px] min-w-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                        micEnabled
                          ? 'bg-white text-[#080808]'
                          : 'bg-black/80 text-white border border-white/25'
                      }`}
                    >
                      {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                      <span>{micEnabled ? 'Micro actif' : 'Micro coupé'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCameraEnabled((v) => !v)}
                      className={`min-h-[40px] min-w-[40px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                        cameraEnabled
                          ? 'bg-white text-[#080808]'
                          : 'bg-black/80 text-white border border-white/25'
                      }`}
                    >
                      {cameraEnabled ? <Camera className="w-3.5 h-3.5" /> : <CameraOff className="w-3.5 h-3.5" />}
                      <span>{cameraEnabled ? 'Caméra' : 'Cam. off'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-4 space-y-3 bg-white dark:bg-[#0E0E0E] border-t border-[#EAEAEA] dark:border-[#242424]">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold">{t.live.mediaCheckTitle}</p>
                  <button
                    type="button"
                    disabled={checkingDevices}
                    onClick={handleCheckDevices}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    {checkingDevices ? t.common.loading : t.live.checkDevices}
                  </button>
                </div>

                {deviceCheck ? (
                  <div className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#8A8A8A]">Caméra</span>
                      <span className="font-medium inline-flex items-center gap-1">
                        {deviceCheck.cameraPermission === 'granted' ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Autorisée</span>
                          </>
                        ) : deviceCheck.cameraPermission === 'denied' ? (
                          <>
                            <ShieldAlert className="w-3.5 h-3.5 text-red-600" />
                            <span className="text-red-600">Refusée</span>
                          </>
                        ) : (
                          <span>{deviceCheck.hasCameraHardware ? 'Détectée' : 'À vérifier'}</span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-[#8A8A8A]">Microphone</span>
                      <span className="font-medium inline-flex items-center gap-1">
                        {deviceCheck.microphonePermission === 'granted' ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Autorisé</span>
                          </>
                        ) : deviceCheck.microphonePermission === 'denied' ? (
                          <>
                            <ShieldAlert className="w-3.5 h-3.5 text-red-600" />
                            <span className="text-red-600">Refusé</span>
                          </>
                        ) : (
                          <span>{deviceCheck.hasMicrophoneHardware ? 'Détecté' : 'À vérifier'}</span>
                        )}
                      </span>
                    </div>

                    {deviceCheck.errorMessage && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400 pt-1">
                        {deviceCheck.errorMessage}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-[11px] text-[#8A8A8A] leading-relaxed">
                    Testez vos autorisations audio et vidéo avant de lancer votre session. La diffusion vidéo réseau sera connectée à l’étape 2.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Live Configuration Form */}
          <div className="lg:col-span-7 space-y-4">
            {error && (
              <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-600 dark:text-red-400 font-medium">
                {error}
              </div>
            )}

            {/* Cover Upload */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#8A8A8A]">{t.live.fieldCover}</label>
              {coverPreviewUrl ? (
                <div className="relative h-40 rounded-xl overflow-hidden border border-[#EAEAEA] dark:border-[#242424] bg-[#F5F5F5] dark:bg-[#141414]">
                  <img src={coverPreviewUrl} alt="Aperçu couverture" className="w-full h-full object-cover" />
                  <div className="absolute bottom-2.5 right-2.5 flex items-center gap-2">
                    <label className="px-3 py-1.5 rounded-lg bg-[#080808]/85 text-white text-xs font-semibold cursor-pointer">
                      Changer
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setCoverFile(null)}
                      className="px-3 py-1.5 rounded-lg bg-white/95 text-[#080808] text-xs font-semibold"
                    >
                      Retirer
                    </button>
                  </div>
                </div>
              ) : (
                <label className="flex items-center justify-center gap-2 h-24 rounded-xl border border-dashed border-[#D4D4D4] dark:border-[#333333] bg-[#FAFAFA] dark:bg-[#121212] hover:border-[#080808] dark:hover:border-white cursor-pointer text-xs text-[#8A8A8A] transition-colors">
                  <ImagePlus className="w-4 h-4" />
                  <span>Ajouter une image de couverture</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {/* Title */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[#8A8A8A]">{t.live.fieldTitle}</label>
              <input
                type="text"
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex. Session questions-réponses produit BLOU"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
              />
            </div>

            {/* Optional Description */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[#8A8A8A]">{t.live.fieldDescription}</label>
              <textarea
                rows={3}
                maxLength={600}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Présentez le thème de votre direct..."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
              />
            </div>

            {/* Category Sub-page Trigger */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[#8A8A8A]">{t.live.fieldCategory}</label>
              <button
                type="button"
                onClick={() => setSubPage('category')}
                className="w-full min-h-[46px] px-3.5 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
              >
                <span className="font-medium truncate">{t.live.categories[category]}</span>
                <ChevronRight className="w-4 h-4 text-[#8A8A8A] shrink-0" />
              </button>
            </div>

            {/* Visibility Sub-page Trigger */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[#8A8A8A]">{t.live.fieldVisibility}</label>
              <button
                type="button"
                onClick={() => setSubPage('visibility')}
                className="w-full min-h-[46px] px-3.5 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {visibility === 'public' ? <Globe className="w-4 h-4 shrink-0" /> : <Lock className="w-4 h-4 shrink-0" />}
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {visibility === 'public' ? t.live.visibilityPublic : t.live.visibilityPrivate}
                    </p>
                    <p className="text-[11px] text-[#8A8A8A] truncate">
                      {visibility === 'public' ? t.live.visibilityPublicDesc : t.live.visibilityPrivateDesc}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8A8A8A] shrink-0" />
              </button>
            </div>

            {/* Mode Sub-page Trigger */}
            <div className="space-y-1">
              <label className="block text-xs font-medium text-[#8A8A8A]">{t.live.fieldMode}</label>
              <button
                type="button"
                onClick={() => setSubPage('mode')}
                className="w-full min-h-[46px] px-3.5 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] flex items-center justify-between gap-2 text-left hover:border-[#080808] dark:hover:border-white transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {mode === 'solo' ? <User className="w-4 h-4 shrink-0" /> : <Users className="w-4 h-4 shrink-0" />}
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {mode === 'solo' ? t.live.modeSolo : t.live.modeGuests}
                    </p>
                    <p className="text-[11px] text-[#8A8A8A] truncate">
                      {mode === 'solo' ? t.live.modeSoloDesc : t.live.modeGuestsDesc}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8A8A8A] shrink-0" />
              </button>
            </div>

            {/* Optional Schedule */}
            <div className="rounded-xl border border-[#EAEAEA] dark:border-[#242424] p-3.5 space-y-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="flex items-center gap-2 text-xs font-semibold">
                  <Calendar className="w-4 h-4" />
                  <span>Programmer ce direct dans « Prochains directs »</span>
                </span>
                <input
                  type="checkbox"
                  checked={isScheduled}
                  onChange={(e) => setIsScheduled(e.target.checked)}
                  className="w-4 h-4 accent-[#080808] dark:accent-white"
                />
              </label>

              {isScheduled && (
                <input
                  type="datetime-local"
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-xs rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424]"
                />
              )}
            </div>

            {/* Primary Actions */}
            <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
              {isScheduled ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmit(false)}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Calendar className="w-4 h-4" />
                  <span>{submitting ? t.common.loading : t.live.scheduleLive}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleSubmit(true)}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#080808] dark:bg-white text-white dark:text-[#080808] text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <Radio className="w-4 h-4" />
                  <span>{submitting ? t.common.loading : t.live.startMyLive}</span>
                </button>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={() => handleSubmit(false)}
                className="min-h-[46px] px-4 py-2.5 rounded-xl border border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {t.live.savePreparing}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

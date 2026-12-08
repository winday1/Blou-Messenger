import { Mic, MicOff, Phone, PhoneOff, RefreshCw, Video, VideoOff } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { apiFetch } from '../services/api';
import { Avatar } from './Avatar';

export function CallOverlay() {
  const {
    incomingCall,
    setIncomingCall,
    activeCall,
    setActiveCall,
    sendWsEvent,
    wsSignalListeners,
    refreshCalls,
  } = useBlou();

  const [muted, setMuted] = useState(false);
  const [camEnabled, setCamEnabled] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [statusLabel, setStatusLabel] = useState('Connexion...');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const cleanupMedia = () => {
    pcRef.current?.close();
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
  };

  useEffect(() => {
    if (!activeCall) {
      cleanupMedia();
      setElapsedSec(0);
      setMediaError(null);
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    setCamEnabled(activeCall.callType === 'video');
    setStatusLabel(activeCall.isInitiator ? 'Appel en cours...' : 'Connexion WebRTC...');

    const initWebRtc = async () => {
      try {
        const cfg = await apiFetch<{ iceServers: RTCIceServer[] }>('/api/webrtc/config');
        if (cancelled) return;

        const pc = new RTCPeerConnection({ iceServers: cfg.iceServers });
        pcRef.current = pc;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: activeCall.callType === 'video' ? { facingMode } : false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        pc.onicecandidate = (evt) => {
          if (evt.candidate) {
            sendWsEvent('call:signal', {
              callId: activeCall.callId,
              conversationId: activeCall.conversationId,
              signal: { type: 'candidate', candidate: evt.candidate },
            });
          }
        };

        pc.ontrack = (evt) => {
          const remoteStream = evt.streams[0];
          if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream;
          if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream;
          setStatusLabel('Connecté');
          if (!timerId) {
            timerId = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setStatusLabel('Connecté');
            if (!timerId) {
              timerId = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
            }
          } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setStatusLabel('Connexion interrompue');
          }
        };

        const handleSignal = async (event: string, payload: any) => {
          if (payload?.callId !== activeCall.callId) return;
          if (event === 'call:accepted' && activeCall.isInitiator) {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendWsEvent('call:signal', {
              callId: activeCall.callId,
              conversationId: activeCall.conversationId,
              signal: { type: 'offer', sdp: offer },
            });
          } else if (event === 'call:declined' || event === 'call:ended') {
            cleanupMedia();
            setActiveCall(null);
            refreshCalls().catch(() => {});
          } else if (event === 'call:signal' && payload.signal) {
            const sig = payload.signal;
            if (sig.type === 'offer' && sig.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendWsEvent('call:signal', {
                callId: activeCall.callId,
                conversationId: activeCall.conversationId,
                signal: { type: 'answer', sdp: answer },
              });
            } else if (sig.type === 'answer' && sig.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(sig.sdp));
            } else if (sig.type === 'candidate' && sig.candidate) {
              await pc.addIceCandidate(new RTCIceCandidate(sig.candidate)).catch(() => {});
            }
          }
        };

        wsSignalListeners.current.add(handleSignal);
        return () => {
          wsSignalListeners.current.delete(handleSignal);
        };
      } catch (err: any) {
        setMediaError(err.message || 'Impossible d’accéder au microphone ou à la caméra.');
      }
    };

    const cleanupPromise = initWebRtc();
    return () => {
      cancelled = true;
      if (timerId) clearInterval(timerId);
      cleanupPromise.then((fn) => typeof fn === 'function' && fn());
      cleanupMedia();
    };
  }, [activeCall?.callId]);

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = muted;
    });
    setMuted(!muted);
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !camEnabled;
    });
    setCamEnabled(!camEnabled);
  };

  const switchCamera = async () => {
    if (!localStreamRef.current || !pcRef.current) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: nextFacing } });
      const newTrack = newStream.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newTrack) {
        await sender.replaceTrack(newTrack);
        localStreamRef.current.getVideoTracks().forEach((t) => t.stop());
        localStreamRef.current.addTrack(newTrack);
        if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
        setFacingMode(nextFacing);
      }
    } catch {
      // Single camera device
    }
  };

  const endCall = async () => {
    if (activeCall) {
      await apiFetch(`/api/calls/${activeCall.callId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ended' }),
      }).catch(() => {});
      refreshCalls().catch(() => {});
    }
    cleanupMedia();
    setActiveCall(null);
  };

  const acceptIncoming = async () => {
    if (!incomingCall) return;
    await apiFetch(`/api/calls/${incomingCall.callId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'active' }),
    });
    setActiveCall({
      callId: incomingCall.callId,
      conversationId: incomingCall.conversationId,
      callType: incomingCall.callType,
      isGroup: incomingCall.isGroup,
      isInitiator: false,
      peerName: `${incomingCall.caller.firstName} ${incomingCall.caller.lastName}`,
      peerAvatar: incomingCall.caller.avatarUrl,
    });
    setIncomingCall(null);
  };

  const declineIncoming = async () => {
    if (!incomingCall) return;
    await apiFetch(`/api/calls/${incomingCall.callId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'declined' }),
    }).catch(() => {});
    setIncomingCall(null);
    refreshCalls().catch(() => {});
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  if (incomingCall && !activeCall) {
    return (
      <div className="fixed inset-0 z-50 bg-[#080808]/95 text-white flex flex-col items-center justify-center p-6 space-y-6">
        <Avatar
          src={incomingCall.caller.avatarUrl}
          name={`${incomingCall.caller.firstName} ${incomingCall.caller.lastName}`}
          size="xl"
        />
        <div className="text-center space-y-1">
          <p className="text-xs uppercase tracking-widest text-white/60">
            {incomingCall.callType === 'video' ? 'Appel vidéo entrant' : 'Appel audio entrant'}
          </p>
          <h2 className="text-2xl font-semibold">
            {incomingCall.caller.firstName} {incomingCall.caller.lastName}
          </h2>
          <p className="text-sm text-white/60 font-mono-tabular">@{incomingCall.caller.username}</p>
        </div>
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={declineIncoming}
            className="w-16 h-16 rounded-full bg-red-600 flex items-center justify-center hover:bg-red-500 transition-colors"
          >
            <PhoneOff className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={acceptIncoming}
            className="w-16 h-16 rounded-full bg-emerald-600 flex items-center justify-center hover:bg-emerald-500 transition-colors"
          >
            <Phone className="w-6 h-6" />
          </button>
        </div>
      </div>
    );
  }

  if (!activeCall) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#080808] text-white flex flex-col">
      <audio ref={remoteAudioRef} autoPlay />

      <div className="shrink-0 px-5 pt-safe py-4 flex items-center justify-between border-b border-white/10">
        <div>
          <p className="text-sm font-semibold">{activeCall.peerName}</p>
          <p className="text-xs text-white/60 font-mono-tabular">
            {statusLabel} {elapsedSec > 0 ? `· ${formatDuration(elapsedSec)}` : ''}
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-0 relative flex items-center justify-center p-4">
        {mediaError ? (
          <div className="max-w-sm text-center space-y-3">
            <p className="text-sm text-red-400">{mediaError}</p>
            <button type="button" onClick={endCall} className="px-4 py-2 rounded-lg bg-white text-[#080808] text-xs font-semibold">
              Fermer
            </button>
          </div>
        ) : activeCall.callType === 'video' ? (
          <>
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-contain rounded-2xl bg-black" />
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-6 right-6 w-28 sm:w-40 aspect-[3/4] object-cover rounded-xl border border-white/20 bg-black"
            />
          </>
        ) : (
          <div className="flex flex-col items-center space-y-4">
            <Avatar src={activeCall.peerAvatar} name={activeCall.peerName} size="xl" />
            <p className="text-sm text-white/70">{statusLabel}</p>
          </div>
        )}
      </div>

      <div className="shrink-0 pb-safe py-5 px-6 border-t border-white/10 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={toggleMute}
          className={`w-12 h-12 rounded-full flex items-center justify-center ${
            muted ? 'bg-white text-[#080808]' : 'bg-white/15 text-white'
          }`}
        >
          {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        {activeCall.callType === 'video' && (
          <>
            <button
              type="button"
              onClick={toggleCamera}
              className={`w-12 h-12 rounded-full flex items-center justify-center ${
                !camEnabled ? 'bg-white text-[#080808]' : 'bg-white/15 text-white'
              }`}
            >
              {camEnabled ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={switchCamera}
              className="w-12 h-12 rounded-full bg-white/15 text-white flex items-center justify-center"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={endCall}
          className="w-14 h-12 rounded-full bg-red-600 text-white flex items-center justify-center hover:bg-red-500"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

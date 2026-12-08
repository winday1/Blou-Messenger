export type StreamingProviderName = 'unconfigured' | 'livekit' | 'agora';

export type StreamConnectionState =
  | 'uninitialized'
  | 'awaiting_provider'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export type MediaPermissionState = 'prompt' | 'granted' | 'denied' | 'unsupported' | 'unknown';

export interface MediaDeviceCheckResult {
  supported: boolean;
  cameraPermission: MediaPermissionState;
  microphonePermission: MediaPermissionState;
  hasCameraHardware: boolean;
  hasMicrophoneHardware: boolean;
  previewStream: MediaStream | null;
  errorMessage?: string | null;
}

export interface StreamJoinTokenPayload {
  providerConfigured: boolean;
  provider: StreamingProviderName;
  stage: number;
  token: string | null;
  roomName: string;
  participantIdentity: string;
  role: 'host' | 'cohost' | 'guest' | 'viewer';
  permissions: {
    canPublishAudio: boolean;
    canPublishVideo: boolean;
    canSubscribe: boolean;
  };
}

export interface StreamingConnectOptions {
  liveId: string;
  tokenPayload: StreamJoinTokenPayload;
  audioEnabled?: boolean;
  videoEnabled?: boolean;
}

export interface MediaCheckOptions {
  audio: boolean;
  video: boolean;
  facingMode?: 'user' | 'environment';
  deviceId?: string;
}

export interface StreamingProvider {
  readonly name: StreamingProviderName;
  readonly isConfigured: boolean;
  getConnectionState(): StreamConnectionState;
  checkLocalMediaDevices(options: MediaCheckOptions): Promise<MediaDeviceCheckResult>;
  releasePreviewStream(stream: MediaStream | null): void;
  connect(options: StreamingConnectOptions): Promise<{ connected: boolean; reason?: string }>;
  disconnect(): Promise<void>;
  setAudioEnabled(enabled: boolean): Promise<void>;
  setVideoEnabled(enabled: boolean): Promise<void>;
}

async function queryBrowserPermission(name: 'camera' | 'microphone'): Promise<MediaPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const res = await navigator.permissions.query({ name: name as PermissionName });
    if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
      return res.state;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Default Stage 1 StreamingProvider implementation.
 * Explicitly avoids creating any fake network stream or simulated video broadcast.
 * Supports real browser camera/microphone permission & hardware verification on creator/guest prep.
 */
export class UnconfiguredStreamingProvider implements StreamingProvider {
  readonly name: StreamingProviderName = 'unconfigured';
  readonly isConfigured = false;
  private state: StreamConnectionState = 'awaiting_provider';

  getConnectionState(): StreamConnectionState {
    return this.state;
  }

  async checkLocalMediaDevices(options: MediaCheckOptions): Promise<MediaDeviceCheckResult> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices) {
      return {
        supported: false,
        cameraPermission: 'unsupported',
        microphonePermission: 'unsupported',
        hasCameraHardware: false,
        hasMicrophoneHardware: false,
        previewStream: null,
        errorMessage: 'L’API média du navigateur n’est pas disponible dans cet environnement.',
      };
    }

    const [camPerm, micPerm] = await Promise.all([
      queryBrowserPermission('camera'),
      queryBrowserPermission('microphone'),
    ]);

    let hasCameraHardware = false;
    let hasMicrophoneHardware = false;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      hasCameraHardware = devices.some((d) => d.kind === 'videoinput');
      hasMicrophoneHardware = devices.some((d) => d.kind === 'audioinput');
    } catch {
      // Ignore enumerateDevices failure before permission grant
    }

    if (!options.audio && !options.video) {
      return {
        supported: true,
        cameraPermission: camPerm,
        microphonePermission: micPerm,
        hasCameraHardware,
        hasMicrophoneHardware,
        previewStream: null,
      };
    }

    const buildVideoConstraint = (): boolean | MediaTrackConstraints => {
      if (!options.video) return false;
      if (options.deviceId) {
        return { deviceId: { exact: options.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } };
      }
      return {
        facingMode: { ideal: options.facingMode || 'user' },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      };
    };

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: options.audio,
          video: buildVideoConstraint(),
        });
      } catch (constraintErr: any) {
        if (options.video && (constraintErr?.name === 'OverconstrainedError' || constraintErr?.name === 'NotFoundError')) {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: options.audio,
            video: true,
          });
        } else {
          throw constraintErr;
        }
      }

      const devicesAfter = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (devicesAfter.length > 0) {
        hasCameraHardware = devicesAfter.some((d) => d.kind === 'videoinput');
        hasMicrophoneHardware = devicesAfter.some((d) => d.kind === 'audioinput');
      }

      return {
        supported: true,
        cameraPermission: options.video ? 'granted' : camPerm,
        microphonePermission: options.audio ? 'granted' : micPerm,
        hasCameraHardware,
        hasMicrophoneHardware,
        previewStream: stream,
      };
    } catch (err: any) {
      const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
      return {
        supported: true,
        cameraPermission: options.video && denied ? 'denied' : camPerm,
        microphonePermission: options.audio && denied ? 'denied' : micPerm,
        hasCameraHardware,
        hasMicrophoneHardware,
        previewStream: null,
        errorMessage: denied
          ? 'Autorisation caméra ou microphone refusée. Autorisez l’accès dans votre navigateur.'
          : err?.message || 'Aucun périphérique audio ou vidéo accessible.',
      };
    }
  }

  releasePreviewStream(stream: MediaStream | null): void {
    if (!stream) return;
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }

  async connect(): Promise<{ connected: boolean; reason?: string }> {
    this.state = 'awaiting_provider';
    return {
      connected: false,
      reason: 'STAGE_2_PROVIDER_REQUIRED',
    };
  }

  async disconnect(): Promise<void> {
    this.state = 'disconnected';
  }

  async setAudioEnabled(): Promise<void> {
    // Stage 2 track publish toggle hook
  }

  async setVideoEnabled(): Promise<void> {
    // Stage 2 track publish toggle hook
  }
}

export function createStreamingProvider(): StreamingProvider {
  return new UnconfiguredStreamingProvider();
}

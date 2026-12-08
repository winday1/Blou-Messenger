import { GoogleGenAI, Type } from '@google/genai';
import fs from 'node:fs';
import path from 'node:path';

function getClient(): GoogleGenAI {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new Error("BLOU AI n'est pas configuré : la variable serveur GEMINI_API_KEY est requise.");
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function runBlouAiTextTask(params: {
  action: 'translate' | 'proofread' | 'suggest_replies' | 'summarize' | 'explain' | 'search_info';
  content: string;
  targetLanguage?: string;
  question?: string;
}): Promise<{ result?: string; suggestions?: string[] }> {
  const ai = getClient();

  if (params.action === 'suggest_replies') {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Contexte de la discussion:\n${params.content}\n\nPropose 3 réponses courtes, naturelles et polies dans la langue du dernier message.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{"suggestions":[]}').trim()) as { suggestions?: string[] };
    return { suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 3) : [] };
  }

  let prompt = '';
  switch (params.action) {
    case 'translate':
      prompt = `Traduis fidèlement ce texte en ${params.targetLanguage || 'français'}. Renvoie uniquement la traduction :\n\n${params.content}`;
      break;
    case 'proofread':
      prompt = `Corrige l'orthographe, la grammaire et la ponctuation de ce message sans en changer le sens ni le ton. Renvoie uniquement le texte corrigé :\n\n${params.content}`;
      break;
    case 'summarize':
      prompt = `Résume clairement les points clés et décisions de cette conversation en quelques lignes concises :\n\n${params.content}`;
      break;
    case 'explain':
      prompt = `Explique clairement ce message (contexte, sens, termes techniques ou idiomatiques) de manière simple et concise :\n\n${params.content}`;
      break;
    case 'search_info':
      prompt = `À partir uniquement de l'extrait de conversation suivant, réponds précisément à la question posée.\n\nConversation:\n${params.content}\n\nQuestion:\n${params.question || ''}`;
      break;
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
  });

  return { result: (response.text ?? '').trim() };
}

export async function transcribeVoiceFile(fileName: string, mimeType: string): Promise<string> {
  const ai = getClient();
  const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
  const resolved = path.resolve(uploadsDir, path.basename(fileName));
  if (!resolved.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolved)) {
    throw new Error('Fichier audio introuvable sur le serveur.');
  }
  const base64Audio = fs.readFileSync(resolved).toString('base64');
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'audio/webm',
            data: base64Audio,
          },
        },
        {
          text: 'Transcris exactement ce message vocal dans sa langue originale, sans commentaire.',
        },
      ],
    },
  });
  return (response.text ?? '').trim();
}

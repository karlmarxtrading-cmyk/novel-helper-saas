import { documentBlocks } from './documentBlocks'

self.onmessage = ({ data }: MessageEvent<{ generation: number; text: string; locale: 'en' | 'id' }>) => {
  const groups = documentBlocks(data.text, data.locale)
  self.postMessage({ generation: data.generation, groups })
}

import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';

// Native (Android and iOS): write to cache, then open the share sheet so the file can be saved or sent.
export async function saveFile(name: string, data: string | Uint8Array) {
  const uri = (FileSystem.cacheDirectory ?? '') + name;
  if (typeof data === 'string') await FileSystem.writeAsStringAsync(uri, data);
  else { let bin = ''; for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000)); await FileSystem.writeAsStringAsync(uri, btoa(bin), { encoding: FileSystem.EncodingType.Base64 }); }
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/octet-stream', dialogTitle: 'Save file', UTI: 'public.data' });
}

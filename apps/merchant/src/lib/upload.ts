import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import type { Api } from '@remote-bites/client';
import type { MediaDto } from './studio';

/** Pick a photo from the library (or the file picker on web). */
export async function pickPhoto(): Promise<ImagePicker.ImagePickerAsset | null> {
  if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return null;
  }
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.92, allowsMultipleSelection: false });
  return res.canceled ? null : (res.assets[0] ?? null);
}

/** Take a photo of the dish at the counter. */
export async function takePhoto(): Promise<ImagePicker.ImagePickerAsset | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;
  const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.9 });
  return res.canceled ? null : (res.assets[0] ?? null);
}

/** Upload to /media. Dish photos come back with their background removed when the model is sure. */
export async function uploadPhoto(api: Api, path: string, asset: ImagePicker.ImagePickerAsset): Promise<MediaDto> {
  const form = new FormData();
  const name = asset.fileName ?? 'photo.jpg';
  if (Platform.OS === 'web') {
    const blob = asset.file ?? (await (await fetch(asset.uri)).blob());
    form.append('file', blob, name);
  } else {
    form.append('file', { uri: asset.uri, name, type: asset.mimeType ?? 'image/jpeg' } as unknown as Blob);
  }
  return api.request<MediaDto>(path, { method: 'POST', form });
}

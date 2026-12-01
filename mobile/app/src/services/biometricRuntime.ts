// Боевая сборка биометрии: expo-secure-store + expo-local-authentication + sodium ядра.
import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { createBiometric } from './biometric';
import { getSodium } from './sodium';

export const biometric = createBiometric({
  secure: SecureStore,
  auth: LocalAuthentication,
  sodium: getSodium,
  now: Date.now,
  os: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'other',
});

import { Stack } from 'expo-router';
import { useTheme } from '../../src/ui/theme';
// Фон темы: иначе при переходах просвечивает белый фон стека по умолчанию.
export default function AuthLayout() { const t = useTheme(); return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }} />; }

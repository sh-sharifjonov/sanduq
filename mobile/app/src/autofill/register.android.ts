// Корень для AutofillActivity (modules/sanduq-autofill). Экран загружается, только когда окно открыли.
import { AppRegistry } from 'react-native';

AppRegistry.registerComponent('SanduqAutofill', () => {
  const { AutofillApp, prepare } = require('./AutofillApp') as typeof import('./AutofillApp');
  prepare();
  return AutofillApp;
});

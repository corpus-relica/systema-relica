import { observer } from 'mobx-react';
import GraphView, { type AppProps } from '@relica/3d-graph-ui';
import { useStores } from '../context/RootStoreContext';

/** Graph metadata lives for one authenticated user, across environment changes. */
export const SessionGraphView = observer((props: AppProps) => {
  const { authStore } = useStores();
  if (!authStore.hasValidAuth) return null;
  return <GraphView key={authStore.userId} {...props} />;
});

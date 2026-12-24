import React, { useEffect, useState } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import {
  GlobalConfirmRequest,
  resolveGlobalConfirm,
  subscribeGlobalConfirm,
} from '../../utils/globalConfirm';

export const GlobalConfirmHost: React.FC = () => {
  const [active, setActive] = useState<GlobalConfirmRequest | null>(null);

  useEffect(() => {
    return subscribeGlobalConfirm(setActive);
  }, []);

  return (
    <ConfirmDialog
      open={Boolean(active)}
      kind={active?.kind}
      title={active?.title ?? ''}
      message={active?.message ?? ''}
      confirmLabel={active?.confirmLabel}
      cancelLabel={active?.cancelLabel}
      danger={active?.danger}
      requireAcknowledge={active?.requireAcknowledge ?? true}
      acknowledgeLabel={active?.acknowledgeLabel}
      onConfirm={() => resolveGlobalConfirm(true)}
      onCancel={() => resolveGlobalConfirm(false)}
    />
  );
};

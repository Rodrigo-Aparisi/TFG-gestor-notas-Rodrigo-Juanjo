import { useState } from 'react';
import toast from 'react-hot-toast';
import { useProposals } from '../../contexts/ProposalsContext';
import { MyProposal, proposalService } from '../../services/proposals';
import { isSessionClosedError } from '../../services/tokenStore';
import { confirmDialog } from '../../utils/confirmDialog';
import { getRequestErrorMessage } from '../../utils/errorMessages';
import { ownerName, upperFirst } from './proposalText';

/** Retirar una propuesta mía que espera. */
export function useWithdraw() {
  const { reload } = useProposals();
  const [busy, setBusy] = useState(false);
  const withdraw = async (proposal: MyProposal) => {
    const sure = await confirmDialog({
      title: 'Retirar la propuesta',
      message: `${upperFirst(ownerName(proposal))} dejará de verla y lo que propones se borra.`,
      confirmText: 'Retirarla',
      danger: true,
    });
    if (!sure) return;
    setBusy(true);
    try {
      await proposalService.withdraw(proposal.id);
      toast.success('Propuesta retirada');
    } catch (error) {
      if (isSessionClosedError(error)) return;
      toast.error(getRequestErrorMessage(error, 'No se ha podido retirar. Inténtalo de nuevo.'));
    }
    await reload();
    setBusy(false);
  };
  return { busy, withdraw };
}

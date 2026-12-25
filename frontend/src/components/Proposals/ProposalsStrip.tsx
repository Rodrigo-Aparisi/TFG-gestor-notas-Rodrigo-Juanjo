import { FaMagic } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { useProposals } from '../../contexts/ProposalsContext';
import { proposalName } from './proposalText';
import '../../styles/phone.css';

/** Solo si espera alguna: cuántas y de qué van. Dentro de un grupo, las de sus notas. */
export function ProposalsStrip({ group }: { group?: string }) {
  const { waiting: all } = useProposals();
  const waiting = group ? all?.filter(proposal => proposal.group?.id === group) : all;
  if (!waiting?.length) return null;
  return (
    <Link to="/proposals" className="phone-strip">
      <FaMagic aria-hidden />
      <span>
        {waiting.length === 1 ? '1 propuesta espera' : `${waiting.length} propuestas esperan`}
        <small className="phone-strip-line">{waiting.map(proposalName).join(', ')}</small>
      </span>
      <b>Ver</b>
    </Link>
  );
}

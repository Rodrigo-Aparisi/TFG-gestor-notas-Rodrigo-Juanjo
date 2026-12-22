import React from 'react';

interface GroupTabsProps {
  activeTab: 'notes' | 'members';
  onTabChange: (tab: 'notes' | 'members') => void;
}

const GroupTabs: React.FC<GroupTabsProps> = ({ activeTab, onTabChange }) => {
  return (
    <div className="group-tabs">
      <button
        type="button"
        aria-pressed={activeTab === 'notes'}
        className={`tab ${activeTab === 'notes' ? 'active' : ''}`}
        onClick={() => onTabChange('notes')}
      >
        Notas
      </button>
      <button
        type="button"
        aria-pressed={activeTab === 'members'}
        className={`tab ${activeTab === 'members' ? 'active' : ''}`}
        onClick={() => onTabChange('members')}
      >
        Miembros
      </button>
    </div>
  );
};

export default GroupTabs;

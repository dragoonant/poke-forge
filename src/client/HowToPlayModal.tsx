import React from 'react';

interface HowToPlayModalProps {
  onClose: () => void;
}

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ onClose }) => {
  return (
    <div className="pf-modal-backdrop" onClick={onClose}>
      <div className="pf-modal" onClick={e => e.stopPropagation()}>
        <div className="pf-modal-head">
          <h2>How to Play — Current Standard Rules & Controls</h2>
          <button type="button" className="pf-btn pf-btn-sm" onClick={onClose}>Close</button>
        </div>
        <div className="pf-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13, lineHeight: 1.55, color: '#cbd5e1' }}>
          <section>
            <h3 style={{ margin: '0 0 4px', color: '#7dd3fc', fontSize: 14 }}>Winning the Match</h3>
            <p style={{ margin: 0 }}>
              Take all <strong>6 Prize cards</strong>, Knock Out your opponent’s last Pokémon in play, or win if your opponent cannot draw at the start of their turn.
              Regular Pokémon give <strong>1 Prize</strong>, Pokémon ex give <strong>2 Prizes</strong>, and Mega Evolution Pokémon ex give <strong>3 Prizes</strong>.
            </p>
          </section>
          <section>
            <h3 style={{ margin: '0 0 4px', color: '#7dd3fc', fontSize: 14 }}>Turn Structure & Standard Limits</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li><strong>Mulligans:</strong> If your opening 7-card hand has no Basic Pokémon, it is revealed to your opponent, shuffled back, and redrawn until you have a Basic. After both players set up Active &amp; Bench, revealed mulligan hands are shown for verification and the player who took fewer mulligans may draw 1 extra card per net difference.</li>
              <li><strong>Turn 1 Restriction:</strong> The starting player cannot play a Supporter and cannot attack on Turn 1.</li>
              <li><strong>Per Turn:</strong> Attach 1 Energy from hand, play 1 Supporter, play 1 Stadium, retreat once, and play any number of Basics, Evolutions, Items, Tools, and Abilities.</li>
              <li><strong>Evolving:</strong> Not on Turn 1 or the turn a Pokémon enters play (unless <em>Forest of Vitality</em> is active for Grass Pokémon). Evolving cures Special Conditions.</li>
              <li><strong>Special Keywords:</strong> <em>Tera</em> prevents attack damage on Bench (not damage counters). <em>ACE SPEC</em> cards are limited to 1 per deck. <em>Weakness</em> doubles Active damage; <em>Resistance</em> reduces it by 30.</li>
            </ul>
          </section>
          <section>
            <h3 style={{ margin: '0 0 4px', color: '#7dd3fc', fontSize: 14 }}>Controls & Saves</h3>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              <li><strong>Drag to Play:</strong> Drag playable cards from your hand onto the battlefield (or directly onto a highlighted legal Pokémon or open Bench slot) to play them — tapping a card alone will not accidentally play it.</li>
              <li><strong>Inspect Cards:</strong> Hover over any card with a mouse, or tap and hold on touch screens, to inspect full stats. Release to close.</li>
              <li><strong>Open Information:</strong> Click your Draw Pile (sorted to keep order hidden), either Discard Pile, or press <strong>L</strong> for the Battle Log drawer.</li>
              <li><strong>Autosave:</strong> Progress autosaves after every action in browser storage (`localStorage` is separate between local preview and GitHub Pages).</li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};

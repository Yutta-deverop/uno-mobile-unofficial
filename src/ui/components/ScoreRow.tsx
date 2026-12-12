import { Avatar } from './Avatar';

export interface ScoreRowProps {
  name: string;
  score: number;
  handCount?: number;
  highlight?: boolean;
  winner?: boolean;
  isBot?: boolean;
  you?: boolean;
  disconnected?: boolean;
}

export function ScoreRow({
  name,
  score,
  handCount,
  highlight = false,
  winner = false,
  isBot = false,
  you = false,
  disconnected = false,
}: ScoreRowProps) {
  return (
    <div
      className={`score-row ${highlight ? 'score-row--highlight' : ''} ${
        winner ? 'score-row--winner' : ''
      }`.trim()}
    >
      <Avatar name={name} size="sm" muted={disconnected} />
      <span className="score-row__name">
        {name}
        {you ? <span className="score-row__you">あなた</span> : null}
        {isBot ? <span className="score-row__you">CPU</span> : null}
        {disconnected ? <span className="score-row__you">切断</span> : null}
      </span>
      {typeof handCount === 'number' ? (
        <span className="score-row__cards" aria-label={`残り${handCount}枚`}>
          {handCount}枚
        </span>
      ) : null}
      <span className="score-row__score" aria-label={`${score}点`}>
        {score}
        <span className="score-row__unit">点</span>
      </span>
    </div>
  );
}

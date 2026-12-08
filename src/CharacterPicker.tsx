import { useState } from "react";
import { castByGender, castCatalog } from "../electron/cast";
import { RefreshCw, Check, Search } from "lucide-react";
import type { Appearance, Gender } from "./api";
import {
  randomAppearance,
  styleNames,
  castNames,
  suggestedNames,
} from "../electron/appearance";
import { Avatar, CharacterPreview } from "./Characters";
export default function CharacterPicker({
  value,
  onChange,
  name,
  onName,
}: {
  value: Appearance;
  onChange: (a: Appearance) => void;
  name?: string;
  onName?: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("전체");
  const choices = castByGender[value.gender]
    .map((c, style) => ({ ...c, style }))
    .filter(
      (c) =>
        (group === "전체" || c.group.includes(group)) &&
        `${c.name} ${c.korean}`
          .toLowerCase()
          .includes(query.toLowerCase().trim()),
    );
  const matches = suggestedNames(value.gender, name);
  return (
    <div className="character-picker">
      <div className="character-studio">
        <div className="studio-portrait">
          <span>THE OFFICE CAST</span>
          <CharacterPreview appearance={value} />
          <small>{castNames[value.gender][value.style]}</small>
        </div>
        <div className="studio-controls">
          <div className="studio-label">The Office 캐릭터</div>
          <div className="gender-switch" role="group" aria-label="캐릭터 성별">
            {(["male", "female"] as Gender[]).map((g) => (
              <button
                type="button"
                key={g}
                aria-pressed={value.gender === g}
                onClick={() => {
                  onChange(randomAppearance(g));
                  setQuery("");
                }}
              >
                {g === "male" ? "남성" : "여성"}
              </button>
            ))}
          </div>
          <p>
            3–4등신의 픽셀 캐릭터,
            <br />
            드라마 속 동료의 스타일로.
          </p>
          <div className="cast-search">
            <Search size={12} />
            <input
              aria-label="캐릭터 검색"
              placeholder="영문·한글 이름 검색"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="cast-groups" role="group" aria-label="등장 구역">
            {["전체", "사무실", "창고", "본사", "다른 지점"].map((g) => (
              <button
                type="button"
                key={g}
                aria-pressed={group === g}
                onClick={() => setGroup(g)}
              >
                {g}
              </button>
            ))}
          </div>
          <small className="cast-count">
            전체 {castCatalog.length}명 · 현재 {choices.length}명
          </small>
          <div
            className="style-swatches cast-grid"
            role="group"
            aria-label="The Office 캐릭터 선택"
          >
            {choices.map((c) => (
              <button
                type="button"
                key={c.name}
                aria-pressed={value.style === c.style}
                aria-label={c.name}
                onClick={() => onChange({ ...value, style: c.style })}
              >
                <Avatar appearance={{ ...value, style: c.style }} size={42} />
                <span>{c.name}</span>
                <small>{c.korean}</small>
                {value.style === c.style && <Check size={11} />}
              </button>
            ))}
            {!choices.length && <p>일치하는 캐릭터가 없습니다.</p>}
          </div>
          <span className="style-caption">
            {styleNames[value.gender][value.style]}
          </span>
          <button
            type="button"
            className="reroll-style"
            onClick={() =>
              onChange(randomAppearance(value.gender, value.style))
            }
          >
            <RefreshCw size={12} />
            스타일 다시 뽑기
          </button>
        </div>
      </div>
      {onName && (
        <div className="suggested-names">
          <span>{value.gender === "male" ? "남성" : "여성"} 이름 추천</span>
          <div>
            {(matches.length ? matches : suggestedNames(value.gender))
              .slice(0, 6)
              .map((n) => (
                <button key={n} type="button" onClick={() => onName(n)}>
                  {n}
                </button>
              ))}
          </div>
          <button
            type="button"
            className="cast-name-choice"
            onClick={() => onName(castNames[value.gender][value.style])}
          >
            캐릭터 이름 사용 · {castNames[value.gender][value.style]}
          </button>
          {name && !matches.length && (
            <small>직접 입력한 이름도 사용할 수 있습니다.</small>
          )}
        </div>
      )}
    </div>
  );
}

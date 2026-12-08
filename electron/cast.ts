import type { Gender, Appearance } from "./types";
export interface CastCharacter {
  name: string;
  korean: string;
  gender: Gender;
  sheet: number;
  column: number;
  group: string;
  sleeve: string;
  skin: string;
}
const groups: [string, string, Gender, string, string, string][][] = [
  [
    ["Michael Scott", "마이클 스콧", "male", "사무실", "#2c3d54", "#dfb08e"],
    ["Jim Halpert", "짐 할퍼트", "male", "사무실", "#a2bfd6", "#e0b792"],
    [
      "Dwight Schrute",
      "드와이트 슈루트",
      "male",
      "사무실",
      "#b69645",
      "#d7ab83",
    ],
    ["Darryl Philbin", "대릴 필빈", "male", "창고", "#a1a7a4", "#875838"],
    ["Pam Beesly", "팸 비즐리", "female", "사무실", "#594458", "#e6bd9c"],
    ["Erin Hannon", "에린 해넌", "female", "사무실", "#80558e", "#e0b18d"],
    ["Angela Martin", "안젤라 마틴", "female", "사무실", "#646466", "#edc6a3"],
    ["Kelly Kapoor", "켈리 카푸어", "female", "사무실", "#254e83", "#b28055"],
  ],
  [
    ["Stanley Hudson", "스탠리 허드슨", "male", "사무실", "#9a9d9b", "#916347"],
    ["Phyllis Vance", "필리스 밴스", "female", "사무실", "#794963", "#e2b89b"],
    ["Kevin Malone", "케빈 말론", "male", "사무실", "#5d6064", "#dab398"],
    [
      "Oscar Martinez",
      "오스카 마르티네즈",
      "male",
      "사무실",
      "#a5becb",
      "#b98b68",
    ],
    [
      "Meredith Palmer",
      "메러디스 팔머",
      "female",
      "사무실",
      "#4d7a7b",
      "#deb49b",
    ],
    ["Creed Bratton", "크리드 브래튼", "male", "사무실", "#62644e", "#d7b395"],
    ["Andy Bernard", "앤디 버나드", "male", "사무실", "#aa9776", "#dfb491"],
    ["Ryan Howard", "라이언 하워드", "male", "사무실", "#41444b", "#d6ac89"],
  ],
  [
    [
      "Toby Flenderson",
      "토비 플렌더슨",
      "male",
      "사무실",
      "#baa88d",
      "#dfb695",
    ],
    [
      "Karen Filippelli",
      "캐런 필리펠리",
      "female",
      "사무실",
      "#4d5054",
      "#c49b7a",
    ],
    ["Gabe Lewis", "게이브 루이스", "male", "사무실", "#484955", "#e2bda1"],
    ["Holly Flax", "홀리 플랙스", "female", "사무실", "#b9ad91", "#e4bb98"],
    ["Nellie Bertram", "넬리 버트럼", "female", "사무실", "#426587", "#e1b491"],
    [
      "Robert California",
      "로버트 캘리포니아",
      "male",
      "본사",
      "#3a3d43",
      "#d2ab8c",
    ],
    ["Jo Bennett", "조 베넷", "female", "본사", "#7c444f", "#d9b092"],
    ["Charles Miner", "찰스 마이너", "male", "본사", "#3e464c", "#8b5e40"],
  ],
  [
    ["Clark Green", "클라크 그린", "male", "사무실", "#a9a1bc", "#d9b291"],
    ["Pete Miller", "피트 밀러", "male", "사무실", "#3c5063", "#e2b99a"],
    [
      "Deangelo Vickers",
      "디앤젤로 비커스",
      "male",
      "사무실",
      "#a69578",
      "#dcb696",
    ],
    ["Jan Levinson", "잰 레빈슨", "female", "본사", "#797d7e", "#e3b997"],
    ["David Wallace", "데이비드 월리스", "male", "본사", "#3b4954", "#d8af8c"],
    ["Todd Packer", "토드 패커", "male", "사무실", "#354c61", "#dbac89"],
    ["Roy Anderson", "로이 앤더슨", "male", "창고", "#9da6a2", "#cfaa87"],
    ["Val Johnson", "발 존슨", "female", "창고", "#9aa7a2", "#946847"],
  ],
  [
    ["Hank Tate", "행크 테이트", "male", "창고·보안", "#344b61", "#885f44"],
    ["Nate Nickerson", "네이트 니커슨", "male", "창고", "#6f7963", "#d5af8e"],
    [
      "Hidetoshi Hasegawa",
      "히데토시 하세가와",
      "male",
      "창고",
      "#a4aca5",
      "#c49a76",
    ],
    ["Lonny Collins", "로니 콜린스", "male", "창고", "#9ba7a4", "#855c40"],
    ["Madge Madsen", "매지 매드슨", "female", "창고", "#a6aca4", "#d7b091"],
    ["Glenn", "글렌", "male", "창고", "#a6aca8", "#d4b291"],
    ["Cathy Simms", "캐시 심스", "female", "사무실", "#92918c", "#d8b18e"],
    ["Luke Cooper", "루크 쿠퍼", "male", "사무실", "#666c72", "#d9b18f"],
  ],
  [
    ["Devin White", "데빈 화이트", "male", "사무실", "#3b4c5e", "#cfa786"],
    ["Tony Gardner", "토니 가드너", "male", "사무실", "#7c7f80", "#d8b294"],
    [
      "Hannah Smoterich-Barr",
      "해나 스모트리치 바",
      "female",
      "사무실",
      "#7b577e",
      "#dab095",
    ],
    ["Josh Porter", "조시 포터", "male", "다른 지점", "#374d67", "#d2ac88"],
    ["Danny Cordray", "대니 코드레이", "male", "사무실", "#333c45", "#cba282"],
    ["AJ", "에이제이", "male", "다른 지점", "#374a60", "#d5ac89"],
    [
      "Jordan Garfield",
      "조던 가필드",
      "female",
      "사무실",
      "#43484d",
      "#deb795",
    ],
    ["Hunter", "헌터", "male", "본사", "#74818a", "#d4ab8a"],
  ],
];
export const castCatalog: CastCharacter[] = groups.flatMap((entries, sheet) =>
  entries.map(([name, korean, gender, group, sleeve, skin], column) => ({
    name,
    korean,
    gender,
    group,
    sheet,
    column,
    sleeve,
    skin,
  })),
);
export const castByGender = {
  male: castCatalog.filter((c) => c.gender === "male"),
  female: castCatalog.filter((c) => c.gender === "female"),
};
export function castCharacter(a: Appearance) {
  return castByGender[a.gender][a.style] || castByGender[a.gender][0];
}

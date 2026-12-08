export const atriumPlan = {
  left: 40,
  width: 1040,
  floorTop: 103,
  floorEnd: 730,
  centre: {x: 455, y: 390},
  foreshortening: .57,
  steps: [
    {radius: 423, color: '#a5b3b3'},
    {radius: 398, color: '#b2bfbd'},
    {radius: 373, color: '#bec9c5'},
    {radius: 348, color: '#c8d0ca'},
  ],
  rug: {radius: 332, color: '#9daa85'},
  skylight: {x: 560, drumRadius: 486, glassRadius: 313, glass: '#dceef0', drum: '#87939c', rim: '#414f58'},
  lamps: [150, 720, 985],
  leather: {light: '#718e7d', mid: '#486959', dark: '#355646', edge: '#253d34', piping: '#a5b9a6'},
  marble: {light: '#484e53', mid: '#31353b', dark: '#23292e'},
};

export const benchPlan = {
  x: (t: number) => 50 - 124 * t * (1 - t),
  y: (t: number) => 17 + 156 * t,
  width: 65,
  height: 190,
  cushions: [.12, .37, .62, .87],
};

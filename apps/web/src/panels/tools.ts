/* Names and keys of the tools: the toolbar, its options and the list of shortcuts say the same. */
export const TOOL_WORDS: Record<string, [string, string]> = {
  select: ['Select', 'V'], hand: ['Move the view', 'H'], zoom: ['Zoom', ''], pen: ['Pen', 'P'], marker: ['Marker', 'Shift P'], eraser: ['Eraser', 'X'], laser: ['Laser pointer', 'L'], sticky: ['Sticky note', 'N'],
  rect: ['Rectangle', 'R'], ellipse: ['Ellipse', 'O'], diamond: ['Diamond', 'D'], triangle: ['Triangle', ''], hexagon: ['Hexagon', ''], pill: ['Pill', ''], cylinder: ['Database', ''], star: ['Star', ''], bubble: ['Speech bubble', ''],
  connector: ['Connector', 'C'], text: ['Text', 'T'], frame: ['Frame', 'F'], image: ['Picture', 'I'], stamp: ['Stamp', 'E'], comment: ['Comment', 'M'], voice: ['Voice', ''],
}
export const NOTES = ['canary', 'peach', 'rose', 'lilac', 'cobalt-soft', 'mint', 'mist', 'white'] as const

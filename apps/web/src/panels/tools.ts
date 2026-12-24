/* Names and keys of the tools, and how to use the less obvious ones: the toolbar, its options and the list of shortcuts say the same. */
export const TOOL_WORDS: Record<string, [string, string, string?]> = {
  select: ['Select', 'V'], hand: ['Move the view', 'H'], zoom: ['Zoom', ''], pen: ['Pen', 'P'], marker: ['Marker', 'Shift P'], eraser: ['Eraser', 'X', 'Drag over things to remove them'], laser: ['Laser pointer', 'L', 'Press and move. Everyone sees it, and it fades.'], sticky: ['Sticky note', 'N'],
  rect: ['Rectangle', 'R'], ellipse: ['Ellipse', 'O'], diamond: ['Diamond', 'D'], triangle: ['Triangle', ''], hexagon: ['Hexagon', ''], pill: ['Pill', ''], cylinder: ['Database', ''], star: ['Star', ''], bubble: ['Speech bubble', ''],
  connector: ['Connector', 'C', 'Drag from one shape to another'], text: ['Text', 'T'], frame: ['Frame', 'F'], image: ['Picture', 'I'], table: ['Table', 'Shift T', 'Or paste cells from a spreadsheet'], embed: ['Web page', 'W', 'Videos, documents, designs. Or paste a link.'], stamp: ['Stamp', 'E'], comment: ['Comment', 'M'], voice: ['Voice', '', 'Say it, and it becomes notes, or keep the recording'],
}
export const NOTES = ['canary', 'peach', 'rose', 'lilac', 'cobalt-soft', 'mint', 'mist', 'white'] as const

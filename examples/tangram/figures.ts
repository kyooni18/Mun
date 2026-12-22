// The seven tangram pieces and the figures they make. Lengths are in tangram units:
// the small square has side 1. A place is [x, y, rotation, flip] about the piece's centroid.

export interface Piece { readonly id: string; readonly clip: string; readonly symmetry: number; readonly response: number; readonly damping: number }
export type Place = readonly [x: number, y: number, rotation: number, flip: 1 | -1]
export interface Figure { readonly id: string; readonly ground: string; readonly ink: string; readonly tones: readonly string[]; readonly places: readonly Place[] }

/** Side of the square box each piece is drawn in. Its centre is the piece's centroid. */
export const pieceBox = 3.2

// Bigger pieces are heavier: a slower, better damped spring. That alone staggers every move.
export const pieces: readonly Piece[] = [
  { id: "L1", clip: "polygon(29.54% 29.54%, 29.54% 90.76%, 90.76% 29.54%)", symmetry: 360, response: 0.78, damping: 0.74 },
  { id: "L2", clip: "polygon(29.54% 29.54%, 29.54% 90.76%, 90.76% 29.54%)", symmetry: 360, response: 0.72, damping: 0.74 },
  { id: "M", clip: "polygon(35.64% 35.64%, 35.64% 78.56%, 78.56% 35.64%)", symmetry: 360, response: 0.62, damping: 0.7 },
  { id: "P", clip: "polygon(19.66% 34.75%, 50.16% 65.25%, 80.34% 65.25%, 49.84% 34.75%)", symmetry: 180, response: 0.56, damping: 0.66 },
  { id: "Q", clip: "polygon(34.75% 34.75%, 34.75% 65.25%, 65.25% 65.25%, 65.25% 34.75%)", symmetry: 90, response: 0.5, damping: 0.64 },
  { id: "S1", clip: "polygon(39.96% 39.96%, 39.96% 69.93%, 69.93% 39.96%)", symmetry: 360, response: 0.44, damping: 0.6 },
  { id: "S2", clip: "polygon(39.96% 39.96%, 39.96% 69.93%, 69.93% 39.96%)", symmetry: 360, response: 0.4, damping: 0.6 },
]

export const figures: readonly Figure[] = [
  {
    id: "Square", ground: "#F4C430", ink: "#1B2559",
    tones: ["#1F2D7A", "#2F49B8", "#D9402F", "#F26B3A", "#FFF6DC", "#4F7BE8", "#17225C"],
    places: [
      [-0.9428, 0.0000, 135, 1], // L1
      [-0.0000, -0.9428, 225, 1], // L2
      [0.9428, 0.9428, 180, 1], // M
      [1.0607, -0.3536, 135, -1], // P
      [0.0000, 0.7071, 45, 1], // Q
      [0.4714, -0.0000, 315, 1], // S1
      [-0.7071, 1.1785, 45, 1], // S2
    ],
  },
  {
    id: "Cat", ground: "#4B2378", ink: "#FFFFFF",
    tones: ["#FF7A3D", "#F2612B", "#FFA04D", "#FFC06A", "#FF8F45", "#FFB057", "#FFA04D"],
    places: [
      [-1.2964, 1.0607, 135, 1], // L1
      [-0.3536, 2.0035, 45, 1], // L2
      [-2.2392, 2.0035, 180, 1], // M
      [2.1213, 2.1213, 135, 1], // P
      [-1.7678, -1.0607, 45, 1], // Q
      [-2.2392, -1.7678, 135, 1], // S1
      [-1.2964, -1.7678, 315, 1], // S2
    ],
  },
  {
    id: "Fish", ground: "#0A5F68", ink: "#FFFFFF",
    tones: ["#FF6F61", "#F4574E", "#FFB38A", "#FFD3A6", "#FFC59B", "#FF9A76", "#FF8468"],
    places: [
      [-0.8264, -0.6357, 39, 1], // L1
      [-0.7279, 0.3020, 219, 1], // L2
      [1.5177, -0.8820, 174, 1], // M
      [0.1668, -1.3326, 39, -1], // P
      [0.0739, 1.1657, 39, 1], // Q
      [1.3572, -0.1542, 219, 1], // S1
      [1.8753, 0.2654, 309, 1], // S2
    ],
  },
  {
    id: "Swan", ground: "#2A45C9", ink: "#FFFFFF",
    tones: ["#E3EAFF", "#FFFFFF", "#C9D6FF", "#F3F6FF", "#FFFFFF", "#DDE6FF", "#FF9440"],
    places: [
      [-0.0000, 2.0035, 45, 1], // L1
      [1.4142, 1.5321, 225, 1], // L2
      [-0.9428, 1.5321, 0, 1], // M
      [-1.7678, 0.0000, 45, 1], // P
      [-1.4142, -1.0607, 45, 1], // Q
      [-1.8856, -1.7678, 135, 1], // S1
      [-2.3570, -1.7678, 315, 1], // S2
    ],
  },
  {
    id: "Boat", ground: "#8CD0F5", ink: "#12305A",
    tones: ["#FFFFFF", "#FFE7A3", "#C9283E", "#A31D3A", "#B92340", "#8C1836", "#DB3B4B"],
    places: [
      [-0.6667, -0.1667, 180, 1], // L1
      [0.6667, -0.1667, 270, 1], // L2
      [0.5000, 0.8333, 225, 1], // M
      [1.5000, 1.0000, 0, -1], // P
      [-1.0000, 1.0000, 0, 1], // Q
      [-1.8333, 0.8333, 90, 1], // S1
      [-0.1667, 1.1667, 270, 1], // S2
    ],
  },
  {
    id: "Rabbit", ground: "#23704A", ink: "#FFFFFF",
    tones: ["#F3DDC3", "#FFEFDC", "#E6C8A8", "#FFD9CF", "#FFF3E4", "#EFD3B6", "#FFFFFF"],
    places: [
      [-0.5893, 1.4142, 135, 1], // L1
      [0.3536, 2.3570, 45, 1], // L2
      [-1.5321, 2.3570, 180, 1], // M
      [-1.4142, -1.7678, 135, -1], // P
      [-1.0607, -0.7071, 45, 1], // Q
      [-1.5321, 0.0000, 135, 1], // S1
      [2.0035, 2.1213, 135, 1], // S2
    ],
  },
  {
    id: "Dancer", ground: "#C92A54", ink: "#FFFFFF",
    tones: ["#3A1D78", "#26135A", "#FFC7A1", "#FFB58A", "#FFD6B8", "#FFC7A1", "#FFB58A"],
    places: [
      [0.1140, -1.3434, 211, 1], // L1
      [0.5702, 0.4862, 31, 1], // L2
      [1.7131, 1.1729, 76, 1], // M
      [0.5978, 2.0583, 121, -1], // P
      [-0.1711, -2.4869, 31, 1], // Q
      [2.1153, -2.0853, 211, 1], // S1
      [-2.1153, -1.5163, 31, 1], // S2
    ],
  },
]

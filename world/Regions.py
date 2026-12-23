mapCentre = 19  # middle row and column of the 39x39 grid
centreRadius = 8  # the centre region is the 17x17 square around it


def regionOf(cell):
    row, col = cell
    dr, dc = row - mapCentre, col - mapCentre
    if max(abs(dr), abs(dc)) <= centreRadius:
        return "centre"
    if abs(dr) >= abs(dc):
        return "north" if dr < 0 else "south"
    return "west" if dc < 0 else "east"

def regionOf(cell):
    row, col = cell
    dr, dc = row - 19, col - 19
    if max(abs(dr), abs(dc)) <= 8:
        return "centre"
    if abs(dr) >= abs(dc):
        return "north" if dr < 0 else "south"
    return "west" if dc < 0 else "east"

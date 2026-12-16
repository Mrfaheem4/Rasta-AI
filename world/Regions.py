def regionOf(cell):
    row, col = cell
    dr, dc = row - 19, col - 19
    if max(abs(dr), abs(dc)) <= 8:
        return "centre"
    if abs(dr) >= abs(dc):
        return "north" if dr < 0 else "south"
    return "west" if dc < 0 else "east"


def cellsIn(region, shape=(39, 39)):
    rows, cols = shape
    return tuple((row, col) for row in range(rows) for col in range(cols) if regionOf((row, col)) == region)

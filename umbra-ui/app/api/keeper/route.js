import { NextResponse } from "next/server";

// Mock keeper bot status
let keeperStatus = {
  isRunning: true,
  lastCheck: new Date().toISOString(),
  positionsChecked: 0,
  liquidationsExecuted: 0,
  positions: [],
};

// Mock positions database
const positions = [
  { id: "0x123...", healthFactor: 0.8, isLiquidatable: true },
  { id: "0x456...", healthFactor: 1.2, isLiquidatable: false },
  { id: "0x789...", healthFactor: 2.5, isLiquidatable: false },
];

export async function GET() {
  // Simulate keeper checking positions
  const liquidatablePositions = positions.filter(p => p.isLiquidatable);
  
  keeperStatus = {
    ...keeperStatus,
    lastCheck: new Date().toISOString(),
    positionsChecked: keeperStatus.positionsChecked + positions.length,
    liquidationsExecuted: keeperStatus.liquidationsExecuted + liquidatablePositions.length,
  };

  // If there are liquidatable positions, simulate execution
  if (liquidatablePositions.length > 0) {
    console.log(`[Keeper] Found ${liquidatablePositions.length} liquidatable position(s)`);
    // In production: execute liquidation transaction
    // await executeLiquidation(liquidatablePositions[0]);
  }

  return NextResponse.json({
    status: keeperStatus,
    liquidatablePositions: liquidatablePositions.map(p => p.id),
    timestamp: new Date().toISOString(),
  });
}

export async function POST(request) {
  const body = await request.json();
  const { action, positionId } = body;

  if (action === "check") {
    // Simulate checking a specific position
    const position = positions.find(p => p.id === positionId);
    return NextResponse.json({
      position: positionId,
      isLiquidatable: position?.isLiquidatable || false,
      healthFactor: position?.healthFactor || "1.0",
    });
  }

  if (action === "execute") {
    // Simulate executing liquidation
    const position = positions.find(p => p.id === positionId);
    if (position && position.isLiquidatable) {
      keeperStatus.liquidationsExecuted += 1;
      position.isLiquidatable = false;
      return NextResponse.json({
        success: true,
        transactionHash: `0x${Math.random().toString(16).substring(2, 66)}`,
        position: positionId,
      });
    }
    return NextResponse.json(
      { error: "Position not liquidatable" },
      { status: 400 }
    );
  }

  return NextResponse.json(
    { error: "Invalid action" },
    { status: 400 }
  );
}

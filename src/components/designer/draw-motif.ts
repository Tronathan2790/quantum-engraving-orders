/** Monochrome engraving motifs drawn in a 100x100 space centered on the origin. */

function ring(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
}

function leaf(ctx: CanvasRenderingContext2D, x: number, y: number, rotation: number, rx = 9, ry = 4) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(0, 8);
  ctx.bezierCurveTo(-14, -2, -8, -14, 0, -6);
  ctx.bezierCurveTo(8, -14, 14, -2, 0, 8);
  ctx.fill();
  ctx.restore();
}

export function drawMotif(
  ctx: CanvasRenderingContext2D,
  motifId: string,
  width: number,
  height: number,
  letter: string,
  fontFamily: string,
) {
  ctx.save();
  const scale = Math.min(width, height) / 100;
  ctx.scale(scale, scale);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = 4.5;
  paint(ctx, motifId, letter, fontFamily);
  ctx.restore();
}

function paint(ctx: CanvasRenderingContext2D, motifId: string, letter: string, fontFamily: string) {
  switch (motifId) {
    case "wedding-rings": {
      ring(ctx, -14, 2, 18);
      ring(ctx, 14, 2, 18);
      return;
    }
    case "hearts": {
      heart(ctx, 0, 2, 2.6);
      return;
    }
    case "botanical-wreath": {
      ctx.beginPath();
      ctx.arc(0, 4, 28, 0.55, Math.PI * 2 - 0.55);
      ctx.stroke();
      for (let index = 0; index < 9; index += 1) {
        const angle = 0.7 + (index / 8) * (Math.PI * 2 - 1.4);
        leaf(ctx, Math.cos(angle) * 28, Math.sin(angle) * 28 + 4, angle, 8, 3.4);
      }
      return;
    }
    case "floral-border": {
      ctx.beginPath();
      ctx.roundRect(-30, -30, 60, 60, 8);
      ctx.stroke();
      for (const [x, y] of [
        [-30, -30],
        [30, -30],
        [-30, 30],
        [30, 30],
      ] as const) {
        ring(ctx, x, y, 6);
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    case "eucalyptus": {
      ctx.beginPath();
      ctx.moveTo(0, -36);
      ctx.quadraticCurveTo(2, 0, 0, 38);
      ctx.stroke();
      const pairs: Array<[number, number, number]> = [
        [-12, -24, -0.8],
        [12, -16, 0.7],
        [-13, -4, -0.9],
        [12, 8, 0.75],
        [-12, 18, -0.7],
        [11, 28, 0.6],
      ];
      for (const [x, y, rotation] of pairs) leaf(ctx, x, y, rotation, 11, 4.5);
      return;
    }
    case "camping": {
      ctx.beginPath();
      ctx.moveTo(-28, 24);
      ctx.lineTo(0, -28);
      ctx.lineTo(28, 24);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-8, 24);
      ctx.lineTo(0, 4);
      ctx.lineTo(8, 24);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-34, 24);
      ctx.lineTo(34, 24);
      ctx.stroke();
      return;
    }
    case "4wd": {
      ctx.beginPath();
      ctx.moveTo(-34, 8);
      ctx.lineTo(-28, 8);
      ctx.lineTo(-20, -6);
      ctx.lineTo(8, -6);
      ctx.lineTo(16, 8);
      ctx.lineTo(34, 8);
      ctx.lineTo(34, 16);
      ctx.lineTo(-34, 16);
      ctx.closePath();
      ctx.stroke();
      ring(ctx, -16, 18, 8);
      ring(ctx, 16, 18, 8);
      ctx.beginPath();
      ctx.moveTo(-16, -6);
      ctx.lineTo(-10, -16);
      ctx.lineTo(6, -16);
      ctx.lineTo(10, -6);
      ctx.stroke();
      return;
    }
    case "fishing": {
      ctx.beginPath();
      ctx.moveTo(-30, 28);
      ctx.quadraticCurveTo(-8, -36, 18, -20);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(18, -20);
      ctx.lineTo(18, 6);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(24, 12, 14, 7, 0.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(36, 10);
      ctx.lineTo(44, 4);
      ctx.lineTo(44, 18);
      ctx.closePath();
      ctx.fill();
      return;
    }
    case "murray-river": {
      ctx.beginPath();
      ctx.moveTo(-40, -8);
      ctx.bezierCurveTo(-16, -28, 8, 16, 40, -6);
      ctx.lineTo(40, 18);
      ctx.bezierCurveTo(10, 36, -12, -4, -40, 16);
      ctx.closePath();
      ctx.fill();
      return;
    }
    case "wine-glasses": {
      for (const x of [-16, 16]) {
        ctx.beginPath();
        ctx.moveTo(x - 12, -8);
        ctx.quadraticCurveTo(x, 14, x + 12, -8);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x - 12, -8);
        ctx.lineTo(x + 12, -8);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x, 6);
        ctx.lineTo(x, 22);
        ctx.moveTo(x - 8, 24);
        ctx.lineTo(x + 8, 24);
        ctx.stroke();
      }
      return;
    }
    case "birthday-cake": {
      ctx.beginPath();
      ctx.rect(-28, 0, 56, 22);
      ctx.rect(-24, -12, 48, 12);
      ctx.stroke();
      for (const x of [-14, 0, 14]) {
        ctx.beginPath();
        ctx.moveTo(x, -12);
        ctx.lineTo(x, -26);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, -30, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    case "paw": {
      ctx.beginPath();
      ctx.ellipse(0, 12, 16, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const [x, y] of [
        [-20, -8],
        [-8, -18],
        [8, -18],
        [20, -8],
      ] as const) {
        ctx.beginPath();
        ctx.ellipse(x, y, 7, 9, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }
    case "monogram": {
      ring(ctx, 0, 0, 32);
      ring(ctx, 0, 0, 26);
      ctx.font = `500 36px ${fontFamily}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(letter.slice(0, 1) || "A", 0, 2);
      return;
    }
    case "crossed-tools": {
      ctx.save();
      ctx.rotate(-0.7);
      ctx.fillRect(-3.5, -34, 7, 54);
      ctx.fillRect(-14, -36, 28, 10);
      ctx.restore();
      ctx.save();
      ctx.rotate(0.7);
      ctx.fillRect(-3.5, -34, 7, 58);
      ctx.beginPath();
      ctx.moveTo(-12, -28);
      ctx.lineTo(12, -28);
      ctx.lineTo(8, -14);
      ctx.lineTo(-8, -14);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }
    default:
      return;
  }
}

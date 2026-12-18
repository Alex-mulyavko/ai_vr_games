import * as T from "three";
import { tubes, coilRadius, halfSpan } from "./extreme";
export function spiralTunnels(group: T.Group) {
  const wall = new T.MeshStandardMaterial({
    color: 0x445471,
    side: T.DoubleSide,
    metalness: 0.4,
    roughness: 0.52,
    flatShading: true,
  });
  const ribs: T.Matrix4[] = [];
  for (const tube of tubes) {
    const half = tube.lane * Math.sin(halfSpan * 2 * Math.PI);
    const axis = new T.Group();
    axis.rotation.y = tube.u * 2 * Math.PI;
    axis.position.set(
      tube.x * Math.cos(axis.rotation.y),
      tube.y + coilRadius,
      -tube.x * Math.sin(axis.rotation.y),
    );
    group.add(axis);
    const shell = new T.Mesh(
      new T.CylinderGeometry(
        coilRadius + 1.7,
        coilRadius + 1.7,
        half * 2,
        40,
        1,
        true,
      ),
      wall,
    );
    shell.rotation.x = Math.PI / 2;
    axis.add(shell);
    const lines = new T.InstancedMesh(
      new T.BoxGeometry(0.16, 0.16, 2 * half),
      new T.MeshBasicMaterial({ color: 0x437698 }),
      12,
    );
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      lines.setMatrixAt(
        i,
        new T.Matrix4().makeTranslation(
          10.45 * Math.cos(a),
          10.45 * Math.sin(a),
          0,
        ),
      );
    }
    axis.add(lines);
    axis.updateMatrix();
    const n = Math.ceil(half / 6);
    for (let i = 0; i <= n; i++)
      ribs.push(
        axis.matrix
          .clone()
          .multiply(
            new T.Matrix4().makeTranslation(0, 0, half * ((2 * i) / n - 1)),
          ),
      );
  }
  const hoops = new T.InstancedMesh(
    new T.TorusGeometry(10.35, 0.098, 6, 48),
    new T.MeshBasicMaterial(),
    ribs.length,
  );
  ribs.forEach((m, i) => {
    hoops.setMatrixAt(i, m);
    hoops.setColorAt(i, new T.Color(i % 4 === 0 ? 0xffb561 : 0x54c8e7));
  });
  group.add(hoops);
}

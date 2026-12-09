import { Stage } from '@/components/glass/Stage';
import { Surface } from '@/components/glass/Surface';
import { Button } from '@/components/ui';

export default function NotFound() {
  return (
    <Stage>
      <main>
        <Surface className="state-card">
          <p className="state-title">找不到這個頁面</p>
          <Button href="/">回到聯絡簿</Button>
        </Surface>
      </main>
    </Stage>
  );
}

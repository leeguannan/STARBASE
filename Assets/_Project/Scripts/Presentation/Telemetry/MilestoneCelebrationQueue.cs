using System;

namespace Starbase.Presentation.Telemetry
{
    /// <summary>
    /// Fixed-capacity FIFO for queued celebrations. The backing array is created
    /// once; enqueue and dequeue are O(1) and never overwrite a pending item.
    /// </summary>
    public sealed class MilestoneCelebrationQueue<T>
    {
        private readonly T[] _items;
        private int _head;
        private int _tail;

        public MilestoneCelebrationQueue(int capacity)
        {
            if (capacity <= 0) { throw new ArgumentOutOfRangeException(nameof(capacity)); }
            _items = new T[capacity];
        }

        public int Capacity { get { return _items.Length; } }
        public int Count { get; private set; }
        public bool IsEmpty { get { return Count == 0; } }
        public bool IsFull { get { return Count == _items.Length; } }

        public bool Enqueue(T item)
        {
            if (Count == _items.Length) { return false; }
            _items[_tail] = item;
            _tail = (_tail + 1) % _items.Length;
            Count++;
            return true;
        }

        public bool TryDequeue(out T item)
        {
            if (Count == 0)
            {
                item = default(T);
                return false;
            }
            item = _items[_head];
            _items[_head] = default(T);
            _head = (_head + 1) % _items.Length;
            Count--;
            return true;
        }
    }
}

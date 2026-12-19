using System;

namespace Starbase.Presentation.Pooling
{
    /// <summary>
    /// Fixed-capacity, main-thread pool. Every instance is created during construction;
    /// Acquire and Release only touch preallocated arrays. Exhaustion returns null.
    /// </summary>
    public sealed class ObjectPool<T> where T : class
    {
        private readonly T[] _items;
        private readonly bool[] _inUse;
        private readonly Action<T> _onAcquire;
        private readonly Action<T> _onRelease;
        private int _activeCount;
        private int _cursor;

        public ObjectPool(int capacity, Func<T> factory, Action<T> onAcquire = null, Action<T> onRelease = null)
        {
            if (capacity <= 0) { throw new ArgumentOutOfRangeException(nameof(capacity), "Capacity must be positive."); }
            if (factory == null) { throw new ArgumentNullException(nameof(factory)); }
            _items = new T[capacity];
            _inUse = new bool[capacity];
            _onAcquire = onAcquire;
            _onRelease = onRelease;
            for (int i = 0; i < capacity; i++)
            {
                T item = factory();
                if (item == null)
                {
                    throw new InvalidOperationException("Pool factory returned null during preallocation.");
                }
                _items[i] = item;
                if (_onRelease != null) { _onRelease(item); }
            }
        }

        public int Capacity { get { return _items.Length; } }
        public int ActiveCount { get { return _activeCount; } }
        public int AvailableCount { get { return _items.Length - _activeCount; } }

        public T Acquire()
        {
            if (_activeCount >= _items.Length) { return null; }
            for (int offset = 0; offset < _items.Length; offset++)
            {
                int index = _cursor + offset;
                if (index >= _items.Length) { index -= _items.Length; }
                if (_inUse[index]) { continue; }
                T item = _items[index];
                if (item == null) { continue; }
                _inUse[index] = true;
                _activeCount++;
                _cursor = index + 1;
                if (_cursor >= _items.Length) { _cursor = 0; }
                if (_onAcquire != null) { _onAcquire(item); }
                return item;
            }
            return null;
        }

        public bool Release(T item)
        {
            if (item == null) { return false; }
            for (int i = 0; i < _items.Length; i++)
            {
                if (!_inUse[i] || !ReferenceEquals(_items[i], item)) { continue; }
                if (_onRelease != null) { _onRelease(item); }
                _inUse[i] = false;
                _activeCount--;
                return true;
            }
            return false;
        }

        public T GetAt(int index)
        {
            if (index < 0 || index >= _items.Length) { throw new ArgumentOutOfRangeException(nameof(index)); }
            return _items[index];
        }

        public bool IsInUse(int index)
        {
            return index >= 0 && index < _items.Length && _inUse[index];
        }
    }
}

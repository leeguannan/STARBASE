using System;
using UnityEngine;
using UnityEngine.EventSystems;

namespace Starbase.Presentation.HUD
{
    /// <summary>Translates a horizontal touch drag over the authored control deck into fin deflection.</summary>
    public sealed class RecoverySteeringPad : MonoBehaviour, IDragHandler
    {
        private Action<float> _dragged;
        private RectTransform _surface;

        public bool IsBound { get { return _dragged != null; } }

        public void Bind(Action<float> dragged)
        {
            _dragged = dragged;
            _surface = transform as RectTransform;
        }

        public void Unbind()
        {
            _dragged = null;
            _surface = null;
        }

        public void OnDrag(PointerEventData eventData)
        {
            if (_dragged == null || eventData == null || eventData.button != PointerEventData.InputButton.Left) { return; }
            float width = _surface != null ? _surface.rect.width : 1000f;
            if (!(width > 0f)) { return; }
            // A full-width sweep spans the complete fin range, so small corrections stay controllable.
            _dragged(eventData.delta.x / width * 2.0f);
        }
    }
}

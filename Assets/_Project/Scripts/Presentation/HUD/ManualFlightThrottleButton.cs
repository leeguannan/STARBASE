using System;
using UnityEngine;
using UnityEngine.EventSystems;

namespace Starbase.Presentation.HUD
{
    /// <summary>
    /// Pointer down/up bridge for the single thumb control. Unity's Button only reports a
    /// completed click, which is insufficient for charging and holding the throttle.
    /// </summary>
    [DisallowMultipleComponent]
    public sealed class ManualFlightThrottleButton : MonoBehaviour, IPointerDownHandler, IPointerUpHandler, IPointerExitHandler
    {
        private Action _pressed;
        private Action _released;

        public bool IsHeld { get; private set; }

        public void Bind(Action pressed, Action released)
        {
            _pressed = pressed;
            _released = released;
        }

        public void Unbind()
        {
            if (IsHeld) { Release(); }
            _pressed = null;
            _released = null;
        }

        public void OnPointerDown(PointerEventData eventData)
        {
            if (IsHeld || eventData == null || eventData.button != PointerEventData.InputButton.Left) { return; }
            IsHeld = true;
            Action handler = _pressed;
            if (handler != null) { handler(); }
        }

        public void OnPointerUp(PointerEventData eventData)
        {
            if (!IsHeld) { return; }
            Release();
        }

        public void OnPointerExit(PointerEventData eventData)
        {
            if (IsHeld) { Release(); }
        }

        private void OnDisable()
        {
            if (IsHeld) { Release(); }
        }

        private void Release()
        {
            IsHeld = false;
            Action handler = _released;
            if (handler != null) { handler(); }
        }
    }
}
